import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { TaughtSign } from "./fewShot";
import type { Take } from "./take";

/** Everything here stays in this browser. Nothing is uploaded. */
interface GesturelyDB extends DBSchema {
  takes: { key: string; value: Take };
  signs: { key: string; value: TaughtSign };
}

let database: Promise<IDBPDatabase<GesturelyDB>> | null = null;

function db() {
  database ??= openDB<GesturelyDB>("gesturely", 1, {
    upgrade(upgrading) {
      upgrading.createObjectStore("takes", { keyPath: "id" });
      upgrading.createObjectStore("signs", { keyPath: "id" });
    },
  }).catch((error) => {
    database = null;
    throw error;
  });
  return database;
}

export const listTakes = async () => (await db()).getAll("takes");
export const saveTake = async (take: Take) => void (await (await db()).put("takes", take));
export const deleteTake = async (id: string) => (await db()).delete("takes", id);
export const clearTakes = async () => (await db()).clear("takes");

export const listSigns = async () => (await db()).getAll("signs");
export const saveSign = async (sign: TaughtSign) => void (await (await db()).put("signs", sign));
/** Saves all of them or, if one fails, none. */
export async function saveSigns(signs: TaughtSign[]): Promise<void> {
  const transaction = (await db()).transaction("signs", "readwrite");
  try {
    // A failed write, such as full storage, ends the transaction, so only that is awaited.
    for (const sign of signs) transaction.store.put(sign).catch(() => {});
  } catch (error) {
    // Unusable data throws here instead, and would leave the earlier signs saved.
    transaction.done.catch(() => {});
    transaction.abort();
    throw error;
  }
  await transaction.done;
}
export const deleteSign = async (id: string) => (await db()).delete("signs", id);
