import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { SEED_TOPICS } from "./seed-topics";
import type { Session, Topic } from "./types";

/**
 * Everything a student does lives in their own browser, in IndexedDB. There
 * are no accounts and no server storage: topics, transcripts and reports never
 * leave the device except for the request that grades them.
 */

interface QuotePairDB extends DBSchema {
  topics: {
    key: string;
    value: Topic;
    indexes: { "by-updated": number };
  };
  sessions: {
    key: string;
    value: Session;
    indexes: { "by-topic": string; "by-created": number };
  };
}

let opening: Promise<IDBPDatabase<QuotePairDB>> | null = null;

function db(): Promise<IDBPDatabase<QuotePairDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser cannot store data locally."));
  }
  opening ??= openDB<QuotePairDB>("quotepair", 1, {
    upgrade(database) {
      database.createObjectStore("topics", { keyPath: "id" }).createIndex("by-updated", "updatedAt");
      const sessions = database.createObjectStore("sessions", { keyPath: "id" });
      sessions.createIndex("by-topic", "topicId");
      sessions.createIndex("by-created", "createdAt");
    },
  }).catch((error: unknown) => {
    opening = null; // let the next call try again (e.g. after storage was freed)
    throw error;
  });
  return opening;
}

export const newId = (): string => crypto.randomUUID();

// --- topics -----------------------------------------------------------------

export async function listTopics(): Promise<Topic[]> {
  return db().then((database) => database.getAllFromIndex("topics", "by-updated"));
}

export const getTopic = (id: string): Promise<Topic | undefined> =>
  db().then((database) => database.get("topics", id));

export async function saveTopic(topic: Topic): Promise<Topic> {
  await db().then((database) => database.put("topics", topic));
  return topic;
}

/** Deletes a topic and every session recorded against it. */
export async function deleteTopic(id: string): Promise<void> {
  await db().then(async (database) => {
    const tx = database.transaction(["topics", "sessions"], "readwrite");
    await tx.objectStore("topics").delete(id);
    for (const key of await tx.objectStore("sessions").index("by-topic").getAllKeys(id)) {
      await tx.objectStore("sessions").delete(key);
    }
    await tx.done;
  });
}

/** Adds any sample topics that are not present yet. Returns how many were added. */
export async function addSampleTopics(): Promise<number> {
  return db().then(async (database) => {
    const tx = database.transaction("topics", "readwrite");
    const store = tx.objectStore("topics");
    let added = 0;
    for (const seed of SEED_TOPICS) {
      if ((await store.get(seed.id)) === undefined) {
        await store.put({ ...seed, createdAt: Date.now(), updatedAt: Date.now() });
        added += 1;
      }
    }
    await tx.done;
    return added;
  });
}

// --- sessions ---------------------------------------------------------------

export const listSessions = (topicId: string): Promise<Session[]> =>
  db().then((database) => database.getAllFromIndex("sessions", "by-topic", topicId));

/** Every analysed session, newest first. */
export const listAnalysedSessions = (): Promise<Session[]> =>
  db().then(async (database) => {
    const all = await database.getAllFromIndex("sessions", "by-created");
    return all.filter((session) => session.analysis !== null).reverse();
  });

export const getSession = (id: string): Promise<Session | undefined> =>
  db().then((database) => database.get("sessions", id));

export async function saveSession(session: Session): Promise<Session> {
  await db().then((database) => database.put("sessions", session));
  return session;
}

export const deleteSession = (id: string): Promise<void> =>
  db().then((database) => database.delete("sessions", id));

/** Records which verdicts the student marked as wrong on a session. */
export async function setSessionDisagreements(id: string, disagreements: string[]): Promise<void> {
  await db().then(async (database) => {
    const session = await database.get("sessions", id);
    if (session) await database.put("sessions", { ...session, disagreements });
  });
}
