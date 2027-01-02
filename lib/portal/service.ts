import "server-only";
import { createHash, randomBytes } from "node:crypto";
import landmarkConfig from "@/config/landmark-config.json";
import {
  CLIP_SCHEMA,
  clipSchema,
  REQUIRED_CONSENTS,
  VIDEO_TYPES,
  type consentSchema,
  type ContributeStatus,
  type reviewActionSchema,
  type reviewFilterSchema,
  type ReviewItem,
  type Status,
  type StorageLevel,
  type UploadRequest,
} from "@/lib/contribute/contract";
import { validLabel } from "@/lib/contribute/prompts";
import { sha256, TERMS_VERSION, termsText } from "@/lib/contribute/terms";
import type { z } from "zod";
import type { Db, Queryable } from "./db";
import { PUT_SECONDS, type Storage, type UploadTarget } from "./storage";

const GB = 1_000_000_000;
/** R2's free tier is 10 GB-month, so uploads stop well before it. */
export const BUDGET = { warn: 7 * GB, block: 8.5 * GB };
export const SESSION_DAYS = 90;
/** Started uploads that never finished are removed after this long. */
const STALE_MINUTES = 60;
/** When an address given out now has stopped working, with time for a slow upload to end */
const WRITABLE = `now() + interval '${PUT_SECONDS + 600} seconds'`;
const MAX_CLIPS = 400;
const MAX_UNFINISHED = 10;
const PAGE = 30;
const EXPORT_PAGE = 25;
/** Reviewed and usable for training */
const USABLE = "('approved', 'relabelled')";

/** A refusal with a message for the person. Anything else thrown is a bug or an outage. */
export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface Portal {
  db: Db;
  storage: Storage;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** No I, L, O or U, so a code can be read aloud and typed back. */
const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 24 letters hold 120 random bits, so guessing one is hopeless. */
export function newWithdrawalCode(): string {
  const letters = Array.from(randomBytes(24), (byte) => CODE_LETTERS[byte % 32]).join("");
  return `GEST-${letters.match(/.{6}/g)!.join("-")}`;
}
/** Accepts small letters, spaces and the usual mix-ups. */
export const cleanCode = (code: string) =>
  code.toUpperCase().replace(/^\s*GEST/, "").replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");

async function log(q: Queryable, actor: string, action: string, about: { contributor?: string; submission?: string; detail?: object } = {}) {
  await q.query("insert into audit_log (actor, action, contributor_id, submission_id, detail) values ($1, $2, $3, $4, $5::jsonb)", [
    actor, action, about.contributor ?? null, about.submission ?? null, JSON.stringify(about.detail ?? {}),
  ]);
}

// --- Consent ------------------------------------------------------------------------------

export const ADULTS_ONLY =
  "You must be 18 or older to contribute. Under section 33 of Kenya’s Data Protection Act, 2019, a child’s data needs verified consent from a parent or guardian, and we cannot check that yet.";

export async function giveConsent({ db }: Portal, input: z.output<typeof consentSchema>, inviteCodes: string[]) {
  if (!input.adult) throw new Refusal(403, ADULTS_ONLY);
  if (REQUIRED_CONSENTS.some((key) => !input.consents[key])) {
    throw new Refusal(400, "Contributing needs the first three agreements. You are free not to give them, and then nothing is sent.");
  }
  const currentHash = await sha256(termsText());
  if (input.termsVersion !== TERMS_VERSION || input.termsSha256 !== currentHash) {
    throw new Refusal(409, "The notice has changed since you opened this page. Reload it and read the new one.");
  }
  if (inviteCodes.length && !inviteCodes.includes(input.inviteCode ?? "")) throw new Refusal(403, "That invite code is not valid.");

  const code = newWithdrawalCode();
  const session = randomBytes(32).toString("base64url");
  const contributor = await db.transaction(async (tx) => {
    const [{ id }] = await tx.query<{ id: string }>(
      `insert into contributors (invite_code, age_18_plus, language, handedness, region, proficiency)
       values ($1, true, $2, $3, $4, $5) returning id`,
      [inviteCodes.length ? input.inviteCode : null, input.language, input.handedness, input.region, input.proficiency]
    );
    const { review, modelTraining, crossBorderStorage, openDataset, videoRetention } = input.consents;
    await tx.query(
      `insert into consent_records (contributor_id, terms_version, terms_sha256, consent_review, consent_model_training,
         consent_cross_border_storage, consent_open_dataset, consent_video_retention, withdrawal_token_hash)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, TERMS_VERSION, currentHash, review, modelTraining, crossBorderStorage, openDataset, videoRetention, hash(cleanCode(code))]
    );
    await tx.query("insert into contributor_sessions (token_hash, contributor_id, expires_at) values ($1, $2, now() + make_interval(days => $3))", [
      hash(session), id, SESSION_DAYS,
    ]);
    await log(tx, "contributor", "consent.given", { contributor: id, detail: { termsVersion: TERMS_VERSION, openDataset, videoRetention } });
    return id;
  });
  return { contributor, session, withdrawalCode: code, termsVersion: TERMS_VERSION, termsSha256: currentHash };
}

interface Contributor {
  id: string;
  language: "asl" | "ksl";
}
/** The person behind a session cookie, or null if it is unknown, expired or withdrawn. */
export async function contributorOf(q: Queryable, session: string | undefined): Promise<Contributor | null> {
  if (!session) return null;
  const [found] = await q.query<Contributor>(
    `select c.id, c.language from contributor_sessions s join contributors c on c.id = s.contributor_id
     where s.token_hash = $1 and s.expires_at > now() and c.withdrawn_at is null`,
    [hash(session)]
  );
  return found ?? null;
}

export async function contributionsOf({ db }: Portal, session: string | undefined): Promise<ContributeStatus["contributor"]> {
  const person = await contributorOf(db, session);
  if (!person) return null;
  const rows = await db.query<{ category: string; label: string; count: number }>(
    `select category, prompted_label as label, count(*)::int as count from submissions
     where contributor_id = $1 and status <> 'uploading' group by 1, 2`,
    [person.id]
  );
  return {
    language: person.language,
    sent: rows.reduce((sum, { count }) => sum + count, 0),
    counts: Object.fromEntries(rows.map(({ category, label, count }) => [`${category}:${label}`, count])),
  };
}

// --- Uploads --------------------------------------------------------------------------------

export async function storageUse(q: Queryable): Promise<{ bytes: number; level: StorageLevel }> {
  const [{ bytes }] = await q.query<{ bytes: number }>("select coalesce(sum(bytes), 0)::float8 as bytes from stored_objects where deleted_at is null");
  return { bytes, level: bytes >= BUDGET.block ? "full" : bytes >= BUDGET.warn ? "low" : "ok" };
}

/** Reserves space for one clip and returns two addresses, each good for one upload. */
export async function startUpload(portal: Portal, session: string | undefined, input: UploadRequest) {
  const { db, storage } = portal;
  await clearStale(portal);
  if (!validLabel(input.language, input.category, input.label)) throw new Refusal(400, "That sign is not on the list.");
  const folder = `clips/${input.id}`;
  const files = [
    { kind: "video", key: `${folder}/video.${VIDEO_TYPES[input.video.type]}`, contentType: input.video.type as string, bytes: input.video.bytes },
    { kind: "landmarks", key: `${folder}/landmarks.json`, contentType: "application/json", bytes: input.landmarks.bytes },
  ];
  const state = await db.transaction(async (tx) => {
    // One at a time, or several uploads together could pass the storage limit.
    await tx.query("select pg_advisory_xact_lock(4711)");
    const person = await contributorOf(tx, session);
    if (!person) throw new Refusal(401, "Agree to the notice first.");
    const [known] = await tx.query<{ contributor_id: string; status: string }>("select contributor_id, status from submissions where id = $1", [input.id]);
    if (known && known.contributor_id !== person.id) throw new Refusal(409, "That clip cannot be sent again.");
    if (known && known.status !== "uploading") return "done" as const;
    if (known) {
      const sizes = await tx.query<{ key: string; bytes: number }>("select key, bytes::float8 as bytes from stored_objects where submission_id = $1", [input.id]);
      if (files.some(({ key, bytes }) => sizes.find((row) => row.key === key)?.bytes !== bytes)) throw new Refusal(409, "That clip was started with another file.");
      await tx.query(`update stored_objects set writable_until = ${WRITABLE} where submission_id = $1`, [input.id]);
      return "again" as const;
    }
    const [{ total, unfinished }] = await tx.query<{ total: number; unfinished: number }>(
      "select count(*)::int as total, (count(*) filter (where status = 'uploading'))::int as unfinished from submissions where contributor_id = $1",
      [person.id]
    );
    if (total >= MAX_CLIPS) throw new Refusal(429, `You have sent ${MAX_CLIPS} clips, which is the most one person can send. Thank you.`);
    if (unfinished >= MAX_UNFINISHED) throw new Refusal(429, "Several uploads are still unfinished. Try again in an hour.");
    const use = await storageUse(tx);
    if (use.bytes + files.reduce((sum, { bytes }) => sum + bytes, 0) > BUDGET.block) {
      throw new Refusal(507, "The project’s free storage is full, so no new clips can be sent for now.");
    }
    await tx.query(
      `insert into submissions (id, contributor_id, language, category, label, prompted_label, is_fingerspelling,
         r2_video_key, r2_landmarks_key, schema_version, frame_count, duration_ms, quality_flags)
       values ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)`,
      [input.id, person.id, input.language, input.category, input.label, input.category === "letter" || input.category === "fingerspell_phrase",
       files[0].key, files[1].key, CLIP_SCHEMA, input.frameCount, input.durationMs, JSON.stringify(input.qualityFlags)]
    );
    for (const { key, kind, contentType, bytes } of files) {
      await tx.query(`insert into stored_objects (key, submission_id, kind, content_type, bytes, writable_until) values ($1, $2, $3, $4, $5, ${WRITABLE})`, [key, input.id, kind, contentType, bytes]);
    }
    return "new" as const;
  });
  if (state === "done") return { done: true as const };
  const [video, landmarks]: UploadTarget[] = await Promise.all(files.map(({ key, ...file }) => storage.uploadTarget(key, file)));
  return { done: false as const, video, landmarks };
}

const isVideo = (type: string, start: Uint8Array) =>
  type === "video/webm"
    ? start[0] === 0x1a && start[1] === 0x45 && start[2] === 0xdf && start[3] === 0xa3
    : new TextDecoder().decode(start.slice(4, 8)) === "ftyp";

/** Checks the files that really arrived, then puts the clip in the review queue. */
export async function finishUpload(portal: Portal, session: string | undefined, id: string) {
  const { db, storage } = portal;
  const person = await contributorOf(db, session);
  if (!person) throw new Refusal(401, "Agree to the notice first.");
  const [clip] = await db.query<{ status: string; language: string; category: string; label: string; frame_count: number }>(
    "select status, language, category, label, frame_count from submissions where id = $1 and contributor_id = $2", [id, person.id]
  );
  if (!clip) throw new Refusal(404, "That clip is not known.");
  if (clip.status !== "uploading") return;
  const files = await objectsOf(db, id);
  for (const file of files) {
    const found = await storage.head(file.key);
    if (!found) throw new Refusal(409, "The files have not arrived yet. Try again.");
    const start = await storage.read(file.key, 16);
    const right = found.bytes === file.bytes && found.contentType.split(";")[0] === file.content_type && (file.kind !== "video" || isVideo(file.content_type, start));
    if (!right) return discard(portal, id, person.id, "The file that arrived is not the one that was announced. Record the clip again.");
  }
  const points = files.find(({ kind }) => kind === "landmarks")!;
  const parsed = clipSchema.safeParse(parseJson(await storage.read(points.key)));
  const matches =
    parsed.success &&
    parsed.data.normalizerVersion === landmarkConfig.normalizerVersion &&
    parsed.data.schemaVersion === landmarkConfig.schemaVersion &&
    parsed.data.language === clip.language && parsed.data.category === clip.category &&
    parsed.data.label === clip.label && parsed.data.frameCount === clip.frame_count;
  if (!matches) return discard(portal, id, person.id, "The points of this clip are damaged or from an older version. Reload the page and record it again.");

  await db.transaction(async (tx) => {
    // The person may have withdrawn while the files were on their way.
    const moved = await tx.query("update submissions set status = 'pending' where id = $1 and status = 'uploading' returning id", [id]);
    if (!moved.length) return;
    await tx.query("update stored_objects set state = 'stored' where submission_id = $1 and state = 'reserved'", [id]);
    await log(tx, "contributor", "clip.received", { contributor: person.id, submission: id });
  });
}

function parseJson(data: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    return null;
  }
}

async function discard(portal: Portal, id: string, contributor: string, message: string): Promise<never> {
  await portal.db.transaction(async (tx) => {
    await markForDeletion(tx, "submission_id = $1", [id]);
    await tx.query("update submissions set status = 'rejected', review_note = 'Refused automatically: files did not match', r2_video_key = null, r2_landmarks_key = null where id = $1 and status = 'uploading'", [id]);
    await log(tx, "system", "clip.refused", { contributor, submission: id });
  });
  await runDeletions(portal);
  throw new Refusal(422, message);
}

interface StoredObject {
  key: string;
  kind: "video" | "landmarks";
  content_type: string;
  bytes: number;
}
const objectsOf = (q: Queryable, id: string) =>
  q.query<StoredObject>("select key, kind, content_type, bytes::float8 as bytes from stored_objects where submission_id = $1 and state in ('reserved', 'stored')", [id]);

// --- Deleting --------------------------------------------------------------------------------

const markForDeletion = (q: Queryable, where: string, params: unknown[]) =>
  q.query(`update stored_objects set state = 'deleting' where state in ('reserved', 'stored') and ${where} returning key`, params);

/**
 * Deletes files that are marked for it. A file that cannot be deleted now stays marked and is tried
 * again on the next call, so a deletion is never forgotten. A file whose upload address still works
 * is deleted now and once more later, in case a slow upload brings it back.
 */
export async function runDeletions({ db, storage }: Portal, limit = 200): Promise<{ deleted: number; waiting: number }> {
  const marked = await db.query<{ key: string; submission_id: string; kind: string; contributor_id: string }>(
    `select o.key, o.submission_id, o.kind, s.contributor_id from stored_objects o join submissions s on s.id = o.submission_id
     where o.state = 'deleting' and (o.deleted_at is null or o.writable_until < now()) order by o.created_at limit $1`, [limit]
  );
  let deleted = 0;
  for (let i = 0; i < marked.length; i += 8) {
    await Promise.all(marked.slice(i, i + 8).map(async ({ key, submission_id, kind, contributor_id }) => {
      try {
        await storage.remove(key);
      } catch {
        console.error("portal: a file could not be deleted and stays marked");
        return;
      }
      const first = await db.query("update stored_objects set deleted_at = now() where key = $1 and deleted_at is null returning key", [key]);
      await db.query("update stored_objects set state = 'deleted' where key = $1 and writable_until < now()", [key]);
      if (!first.length) return;
      deleted += 1;
      await log(db, "system", "file.deleted", { contributor: contributor_id, submission: submission_id, detail: { kind } });
    }));
  }
  const [{ waiting }] = await db.query<{ waiting: number }>("select count(*)::int as waiting from stored_objects where state = 'deleting' and deleted_at is null");
  return { deleted, waiting };
}

/** Uploads that were started and left. Their addresses stopped working long before. */
export async function clearStale(portal: Portal): Promise<void> {
  const stale = await portal.db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `update submissions set status = 'rejected', review_note = 'Upload was never finished', r2_video_key = null, r2_landmarks_key = null
       where status = 'uploading' and created_at < now() - make_interval(mins => $1) returning id`, [STALE_MINUTES]
    );
    if (rows.length) await markForDeletion(tx, "submission_id = any($1::uuid[])", [rows.map(({ id }) => id)]);
    return rows.length;
  });
  if (stale) await runDeletions(portal);
}

/** Ends the consent, forgets the person's details, and deletes all their files. */
export async function withdraw(portal: Portal, by: { code: string } | { session: string | undefined }): Promise<{ clips: number; deleted: number; waiting: number; exported: number; already: boolean }> {
  const { db } = portal;
  const result = await db.transaction(async (tx) => {
    const known = "code" in by ? null : await contributorOf(tx, by.session);
    if (!("code" in by) && !known) throw new Refusal(401, "This browser is not linked to a contribution. Use your withdrawal code.");
    const [consent] = await tx.query<{ contributor_id: string; withdrawn_at: unknown }>(
      `select contributor_id, withdrawn_at from consent_records where ${"code" in by ? "withdrawal_token_hash" : "contributor_id"} = $1 for update`,
      ["code" in by ? hash(cleanCode(by.code)) : known!.id]
    );
    if (!consent) throw new Refusal(404, "No contribution has that code. Check it against your receipt.");
    const person = consent.contributor_id;
    if (consent.withdrawn_at) return { clips: 0, exported: 0, already: true };
    await tx.query("update consent_records set withdrawn_at = now() where contributor_id = $1 and withdrawn_at is null", [person]);
    await tx.query("update contributors set withdrawn_at = now(), handedness = null, region = null, proficiency = null, invite_code = null where id = $1", [person]);
    await tx.query("delete from contributor_sessions where contributor_id = $1", [person]);
    await markForDeletion(tx, "submission_id in (select id from submissions where contributor_id = $1)", [person]);
    const clips = await tx.query(
      `update submissions set status = 'withdrawn', r2_video_key = null, r2_landmarks_key = null, review_note = null, quality_flags = '[]'
       where contributor_id = $1 returning id`, [person]
    );
    const [{ exported }] = await tx.query<{ exported: number }>(
      "select count(distinct i.submission_id)::int as exported from dataset_export_items i join submissions s on s.id = i.submission_id where s.contributor_id = $1", [person]
    );
    await log(tx, "contributor", "consent.withdrawn", { contributor: person, detail: { clips: clips.length, exported } });
    return { clips: clips.length, exported, already: false };
  });
  return { ...result, ...(await runDeletions(portal)) };
}

// --- Review ----------------------------------------------------------------------------------

const ITEM = `select s.id, c.signer_hash as "signerHash", s.language, s.category, s.label, s.prompted_label as "promptedLabel",
  s.is_fingerspelling as "isFingerspelling", s.status, s.frame_count as "frameCount", s.duration_ms as "durationMs",
  s.quality_flags as "qualityFlags", s.review_note as "reviewNote", s.reviewed_at as "reviewedAt", s.created_at as "createdAt",
  s.r2_video_key is not null as "hasVideo", k.consent_video_retention as "keepVideo"
  from submissions s join contributors c on c.id = s.contributor_id
  join lateral (select consent_video_retention from consent_records r where r.contributor_id = c.id order by r.created_at desc limit 1) k on true`;

const asItem = (row: ReviewItem & { reviewedAt: unknown; createdAt: unknown }): ReviewItem => ({
  ...row,
  reviewedAt: row.reviewedAt ? new Date(row.reviewedAt as string).toISOString() : null,
  createdAt: new Date(row.createdAt as string).toISOString(),
});

export async function listSubmissions({ db }: Portal, filter: z.output<typeof reviewFilterSchema>) {
  const { status, language, label, warnings, offset } = filter;
  const where = `where s.status <> 'uploading' and ($1::text is null or s.status = $1) and ($2::text is null or s.language = $2)
    and ($3::text is null or s.label = $3) and (not $4::boolean or jsonb_array_length(s.quality_flags) > 0)`;
  const params = [status === "all" ? null : status, language ?? null, label || null, warnings];
  const [rows, [{ total }]] = await Promise.all([
    db.query<ReviewItem>(`${ITEM} ${where} order by s.created_at, s.id limit ${PAGE} offset $5`, [...params, offset]),
    db.query<{ total: number }>(`select count(*)::int as total from submissions s ${where}`, params),
  ]);
  return { items: rows.map(asItem), total, page: PAGE };
}

export async function reviewOverview(portal: Portal) {
  await clearStale(portal);
  const [counts, use, deletions, exports] = await Promise.all([
    portal.db.query<{ status: Status; count: number }>("select status, count(*)::int as count from submissions where status <> 'uploading' group by 1"),
    storageUse(portal.db),
    runDeletions(portal),
    portal.db.query<{ id: string; createdAt: unknown; clips: number; withdrawn: number }>(
      `select e.id, e.created_at as "createdAt", count(i.submission_id)::int as clips, (count(*) filter (where s.status = 'withdrawn'))::int as withdrawn
       from dataset_exports e left join dataset_export_items i on i.export_id = e.id left join submissions s on s.id = i.submission_id
       group by e.id order by e.created_at desc limit 20`),
  ]);
  return {
    counts: Object.fromEntries(counts.map(({ status, count }) => [status, count])) as Partial<Record<Status, number>>,
    storage: { ...use, ...BUDGET },
    deletionsWaiting: deletions.waiting,
    exports: exports.map((row) => ({ ...row, createdAt: new Date(row.createdAt as string).toISOString() })),
  };
}

async function itemById(q: Queryable, id: string): Promise<ReviewItem> {
  const [row] = await q.query<ReviewItem>(`${ITEM} where s.id = $1 and s.status <> 'uploading'`, [id]);
  if (!row) throw new Refusal(404, "That clip is not known.");
  return asItem(row);
}

/** One clip with addresses that open its files for five minutes. */
export async function openSubmission({ db, storage }: Portal, id: string, reviewer: string) {
  const item = await itemById(db, id);
  const files = item.status === "withdrawn" ? [] : await objectsOf(db, id);
  const url = async (kind: StoredObject["kind"]) => {
    const file = files.find((found) => found.kind === kind);
    return file ? storage.downloadUrl(file.key) : null;
  };
  const [videoUrl, landmarksUrl] = await Promise.all([url("video"), url("landmarks")]);
  if (videoUrl) await log(db, reviewer, "clip.opened", { submission: id });
  return { item, videoUrl, landmarksUrl };
}

export async function decide(portal: Portal, id: string, action: z.output<typeof reviewActionSchema>, reviewer: string): Promise<ReviewItem> {
  await portal.db.transaction(async (tx) => {
    const [clip] = await tx.query<{ status: string; language: "asl" | "ksl"; contributor_id: string; label: string; category: string; r2_landmarks_key: string | null }>(
      "select status, language, contributor_id, label, category, r2_landmarks_key from submissions where id = $1 for update", [id]
    );
    if (!clip || clip.status === "uploading") throw new Refusal(404, "That clip is not known.");
    if (clip.status === "withdrawn") throw new Refusal(409, "This person withdrew their consent, so the clip can no longer be used.");
    const about = { contributor: clip.contributor_id, submission: id };
    if (action.action === "fingerspelling") {
      await tx.query("update submissions set is_fingerspelling = $2 where id = $1", [id, action.value]);
      return log(tx, reviewer, "review.fingerspelling", { ...about, detail: { value: action.value } });
    }
    // Clips that were refused automatically have no files left to approve.
    if (action.action !== "reject" && !clip.r2_landmarks_key) throw new Refusal(409, "The files of this clip are gone, so it cannot be approved.");
    const status: Status = action.action === "approve" ? "approved" : action.action === "reject" ? "rejected" : "relabelled";
    const { label, category } = action.action === "relabel" ? action : clip;
    if (action.action === "relabel" && !validLabel(clip.language, action.category, label)) throw new Refusal(400, "That sign is not on the list.");
    await tx.query(
      `update submissions set status = $2, label = $3, category = $4, review_note = $5, reviewed_by = $6, reviewed_at = now(),
         is_fingerspelling = case when $4 = category then is_fingerspelling else $4 in ('letter', 'fingerspell_phrase') end where id = $1`,
      [id, status, label, category, action.note, reviewer]
    );
    await log(tx, reviewer, `review.${action.action}`, { ...about, detail: action.action === "relabel" ? { from: clip.label, to: label } : {} });

    const [{ keep }] = await tx.query<{ keep: boolean }>(
      "select consent_video_retention as keep from consent_records where contributor_id = $1 order by created_at desc limit 1", [clip.contributor_id]
    );
    if (status === "rejected" || !keep) {
      await markForDeletion(tx, "submission_id = $1 and kind = 'video'", [id]);
      await tx.query("update submissions set r2_video_key = null where id = $1", [id]);
    }
  });
  await runDeletions(portal);
  return itemById(portal.db, id);
}

// --- Export ------------------------------------------------------------------------------------

/** Only reviewed clips of people whose consent still stands. Checked again for every page. */
const EXPORTABLE = `s.status in ${USABLE} and s.r2_landmarks_key is not null and c.withdrawn_at is null
  and not exists (select 1 from consent_records r where r.contributor_id = c.id and (r.withdrawn_at is not null or not r.consent_model_training))`;

export async function startExport({ db }: Portal, language: "asl" | "ksl" | null, reviewer: string) {
  return db.transaction(async (tx) => {
    const [{ id }] = await tx.query<{ id: string }>("insert into dataset_exports (created_by, language) values ($1, $2) returning id", [reviewer, language]);
    const clips = await tx.query(
      `insert into dataset_export_items (export_id, submission_id) select $1, s.id from submissions s join contributors c on c.id = s.contributor_id
       where ${EXPORTABLE} and ($2::text is null or s.language = $2) returning submission_id`, [id, language]
    );
    if (!clips.length) throw new Refusal(409, "There are no approved clips to export yet.");
    await log(tx, reviewer, "dataset.exported", { detail: { export: id, clips: clips.length, language } });
    return { id, clips: clips.length };
  });
}

export interface ExportItem {
  id: string;
  signerHash: string;
  language: "asl" | "ksl";
  category: string;
  label: string;
  isFingerspelling: boolean;
  handedness: "left" | "right" | "ambidextrous";
  openDataset: boolean;
  url: string;
}
export async function exportPage({ db, storage }: Portal, id: string, offset: number): Promise<{ items: ExportItem[]; next: number | null }> {
  const all = await db.query<{ submission_id: string }>(
    "select submission_id from dataset_export_items where export_id = $1 order by submission_id limit $2 offset $3", [id, EXPORT_PAGE, offset]
  );
  if (!all.length && offset === 0) throw new Refusal(404, "That export is not known.");
  const rows = await db.query<Omit<ExportItem, "url"> & { key: string }>(
    `select s.id, c.signer_hash as "signerHash", s.language, s.category, s.label, s.is_fingerspelling as "isFingerspelling", c.handedness,
       (select r.consent_open_dataset from consent_records r where r.contributor_id = c.id order by r.created_at desc limit 1) as "openDataset", s.r2_landmarks_key as key
     from submissions s join contributors c on c.id = s.contributor_id where s.id = any($1::uuid[]) and ${EXPORTABLE} order by s.id`,
    [all.map(({ submission_id }) => submission_id)]
  );
  const items = await Promise.all(rows.map(async ({ key, ...item }) => ({ ...item, url: await storage.downloadUrl(key) })));
  return { items, next: all.length === EXPORT_PAGE ? offset + EXPORT_PAGE : null };
}

/** Clips in an export whose owners have withdrawn since. They must be removed from every copy. */
export async function withdrawnFrom({ db }: Portal, id: string): Promise<string[]> {
  const rows = await db.query<{ submission_id: string }>(
    "select i.submission_id from dataset_export_items i join submissions s on s.id = i.submission_id where i.export_id = $1 and s.status = 'withdrawn' order by 1", [id]
  );
  return rows.map(({ submission_id }) => submission_id);
}
