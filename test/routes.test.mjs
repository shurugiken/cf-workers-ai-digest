import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import worker from "../worker.js";

const token = "test-token-not-real";
const webhook = "https://example.com/mock-webhook";
let modelCalls;
let env;

beforeEach(() => {
  modelCalls = 0;
  env = {
    PREVIEW_TOKEN: token,
    WEBHOOK_URL: webhook,
    AI: {
      async run() {
        modelCalls++;
        return { response: "caf\u00e9 \"digest\" \\" };
      },
    },
  };
});

function request(path, method = "GET", authorization) {
  const headers = authorization ? { Authorization: authorization } : {};
  return worker.fetch(new Request("https://example.com" + path, { method, headers }), env);
}

test("bearer header previews without posting", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected webhook call"); });
  const response = await request("/preview?token=ignored", "GET", "bearer " + token);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.digest, "caf\u00e9 \"digest\" \\");
  assert.equal(body.posted, false);
  assert.equal(modelCalls, 1);
  assert.equal(fetch.mock.callCount(), 0);
});

test("preview uses the configured default model", async (t) => {
  const model = "@cf/meta/llama-4-scout-17b-16e-instruct";
  const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const devVars = readFileSync(new URL("../.dev.vars.example", import.meta.url), "utf8");
  const run = t.mock.method(env.AI, "run");

  const response = await request("/preview", "GET", "Bearer " + token);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).posted, false);
  assert.equal(run.mock.callCount(), 1);
  const [selectedModel] = run.mock.calls[0].arguments;

  assert.equal(selectedModel, model);
  assert.equal(wrangler.match(/^MODEL = "([^"]+)"$/m)?.[1], selectedModel);
  assert.equal(devVars.match(/^# MODEL="([^"]+)"$/m)?.[1], selectedModel);
});

test("preview uses the MODEL override", async (t) => {
  env.MODEL = "test-model-not-real";
  const run = t.mock.method(env.AI, "run");

  const response = await request("/preview", "GET", "Bearer " + token);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).posted, false);
  assert.equal(run.mock.callCount(), 1);
  assert.equal(run.mock.calls[0].arguments[0], env.MODEL);
});

test("bearer header posts once with POST", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const response = await request("/post", "POST", "Bearer " + token);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).posted, true);
  assert.equal(modelCalls, 1);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, webhook);
  assert.equal(options.method, "POST");
  assert.equal(JSON.parse(options.body).content, "caf\u00e9 \"digest\" \\");
});

test("missing and wrong headers are denied on both routes", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected webhook call"); });
  for (const [path, method] of [["/preview", "GET"], ["/post", "POST"]]) {
    for (const auth of [undefined, "Bearer wrong-test-token", "Basic " + token]) {
      const response = await request(path, method, auth);
      assert.equal(response.status, 401);
      assert.equal((await response.json()).ok, false);
    }
  }
  assert.equal(modelCalls, 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("query tokens never authorize either route", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  for (const [path, method] of [["/preview", "GET"], ["/post", "POST"]]) {
    const response = await request(path + "?token=" + token, method);
    assert.equal(response.status, 401);
    assert.match((await response.json()).message, /Authorization/);
  }
  assert.equal(modelCalls, 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("GET on post returns 405 without generating or posting", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected webhook call"); });
  const response = await request("/post", "GET", "Bearer " + token);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
  assert.match((await response.json()).error, /POST/);
  assert.equal(modelCalls, 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the route list omits query parameters", async () => {
  const response = await request("/unknown");
  assert.equal(response.status, 404);
  assert.deepEqual((await response.json()).routes, ["/preview", "/post", "/health"]);
});
