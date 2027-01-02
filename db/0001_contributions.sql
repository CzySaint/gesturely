-- Contributions: who agreed to what, what they sent, and everything done with it.
-- No names, e-mail addresses or IP addresses of contributors are stored anywhere in these tables.

create table contributors (
  id uuid primary key default gen_random_uuid(),
  -- The only identifier that ever leaves the database, in dataset exports. Random, not made from anything personal.
  signer_hash uuid not null unique default gen_random_uuid(),
  invite_code text,
  age_18_plus boolean not null check (age_18_plus),
  language text not null check (language in ('asl', 'ksl')),
  -- Emptied when consent is withdrawn
  handedness text check (handedness in ('left', 'right', 'ambidextrous')),
  region text,
  proficiency text check (proficiency in ('learning', 'conversational', 'fluent', 'native')),
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz
);

-- One row for each time someone agreed. Rows never change, except that withdrawn_at is set once.
create table consent_records (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references contributors (id),
  terms_version text not null,
  terms_sha256 text not null check (terms_sha256 ~ '^[0-9a-f]{64}$'),
  consent_review boolean not null,
  consent_model_training boolean not null,
  consent_cross_border_storage boolean not null,
  consent_open_dataset boolean not null default false,
  consent_video_retention boolean not null default false,
  withdrawal_token_hash text not null unique check (withdrawal_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  check (consent_review and consent_model_training and consent_cross_border_storage)
);
create index consent_records_contributor on consent_records (contributor_id);

-- Lets a browser go on contributing after a reload. Only a hash of the cookie is stored.
create table contributor_sessions (
  token_hash text primary key,
  contributor_id uuid not null references contributors (id),
  expires_at timestamptz not null
);

create table submissions (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references contributors (id),
  language text not null check (language in ('asl', 'ksl')),
  category text not null check (category in ('letter', 'word', 'not_a_sign', 'fingerspell_phrase')),
  label text not null,
  -- What the contributor was asked to sign, kept when a reviewer corrects the label
  prompted_label text not null,
  is_fingerspelling boolean not null default false,
  r2_video_key text,
  r2_landmarks_key text,
  schema_version text not null,
  frame_count integer not null check (frame_count between 1 and 1200),
  duration_ms integer not null check (duration_ms between 1 and 10500),
  quality_flags jsonb not null default '[]',
  -- 'uploading' until both files have arrived and been checked
  status text not null default 'uploading'
    check (status in ('uploading', 'pending', 'approved', 'rejected', 'relabelled', 'withdrawn')),
  review_note text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index submissions_queue on submissions (status, created_at);
create index submissions_contributor on submissions (contributor_id);

-- Every stored file, with its size. The storage limit counts these rows, and deletions are retried from here.
create table stored_objects (
  key text primary key,
  submission_id uuid not null references submissions (id),
  kind text not null check (kind in ('video', 'landmarks')),
  content_type text not null,
  bytes bigint not null check (bytes > 0),
  state text not null default 'reserved' check (state in ('reserved', 'stored', 'deleting', 'deleted')),
  created_at timestamptz not null default now(),
  -- Until then the browser could still write this file, so a deletion is repeated afterwards
  writable_until timestamptz not null,
  deleted_at timestamptz
);
create index stored_objects_state on stored_objects (state);
create index stored_objects_submission on stored_objects (submission_id);

create table dataset_exports (
  id uuid primary key default gen_random_uuid(),
  created_by text not null,
  language text check (language in ('asl', 'ksl')),
  created_at timestamptz not null default now()
);
create table dataset_export_items (
  export_id uuid not null references dataset_exports (id),
  submission_id uuid not null references submissions (id),
  primary key (export_id, submission_id)
);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- 'contributor', 'system' or the reviewer's user id
  actor text not null,
  action text not null,
  contributor_id uuid,
  submission_id uuid,
  detail jsonb not null default '{}'
);
create index audit_log_submission on audit_log (submission_id);

create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;

create function consent_only_withdraw() returns trigger language plpgsql as $$
begin
  if old.withdrawn_at is null and new.withdrawn_at is not null
     and (to_jsonb(new) - 'withdrawn_at') = (to_jsonb(old) - 'withdrawn_at') then
    return new;
  end if;
  raise exception 'consent_records is append-only' using errcode = 'insufficient_privilege';
end $$;

create trigger audit_log_keep before update or delete on audit_log for each row execute function refuse_change();
create trigger audit_log_keep_all before truncate on audit_log for each statement execute function refuse_change();
create trigger consent_keep before delete on consent_records for each row execute function refuse_change();
create trigger consent_keep_all before truncate on consent_records for each statement execute function refuse_change();
create trigger consent_change before update on consent_records for each row execute function consent_only_withdraw();
