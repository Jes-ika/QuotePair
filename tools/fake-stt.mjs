#!/usr/bin/env node
/**
 * A stand-in speech service for trying QuotePair's voice path without a key.
 *
 * It speaks just enough of an OpenAI-style /audio/transcriptions endpoint:
 * it accepts a clip, notes what it was sent, and answers with the next line of
 * a canned transcript. It does NOT listen to the audio. Development and
 * demos only; never run it where strangers can reach it.
 *
 *   node tools/fake-stt.mjs [port]        (default 3199)
 *
 * Point the app at it:
 *   QP_STT_PROVIDER=openai
 *   QP_STT_BASE_URL=http://127.0.0.1:3199
 *   QP_STT_API_KEY=anything
 *   QP_STT_MODEL=fake-asr
 */

import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 3199);

/** Answered one line per clip. A request with no `prompt` field starts over. */
const CANNED = [
  "Okay, so photosynthesis is basically how plants make their own food.",
  "Um, they take in carbon dioxide from the air and water from the soil, and using sunlight they convert those into glucose.",
  "The green pigment is chlorophyll, and it's what captures the light energy.",
  "I think it reflects the green light, which is why leaves look green.",
  "The glucose gets stored as starch, and then respiration breaks it back down to release energy.",
  "Oh, and oxygen is given off as a by-product.",
  "I'm pretty sure all of this happens inside the mitochondria.",
];

let nextLine = 0;

const fieldsOf = (body) => {
  const text = body.toString("latin1");
  const names = [...text.matchAll(/(?:^|;\s*)name="([^"]+)"/g)].map((match) => match[1]);
  const value = (name) => {
    const at = text.indexOf(`name="${name}"`);
    if (at === -1) return null;
    const after = text.indexOf("\r\n\r\n", at);
    const end = text.indexOf("\r\n--", after);
    return text.slice(after + 4, end);
  };
  return { names, value };
};

createServer((request, response) => {
  if (request.method !== "POST" || !request.url?.endsWith("/audio/transcriptions")) {
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: `no route for ${request.method} ${request.url}` }));
    return;
  }
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const body = Buffer.concat(chunks);
    const { names, value } = fieldsOf(body);
    if (value("prompt") === null) nextLine = 0;
    const line = CANNED[nextLine % CANNED.length];
    nextLine += 1;

    console.log(
      [
        `clip received: ${body.length} bytes`,
        `  authorization header: ${request.headers.authorization ? "present" : "MISSING"}`,
        `  fields: ${names.join(", ")}`,
        `  model: ${value("model")}`,
        `  prompt: ${value("prompt") === null ? "(none: first clip)" : `${value("prompt").length} chars`}`,
        `  hotwords: ${value("hotwords") ?? "(none)"}`,
        `  answering with line ${((nextLine - 1) % CANNED.length) + 1} of the canned transcript`,
      ].join("\n"),
    );

    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ id: "fake-1", created: Math.floor(Date.now() / 1000), model: value("model"), text: line }));
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`Fake speech service listening on http://127.0.0.1:${port} (it does not listen to audio)`);
});
