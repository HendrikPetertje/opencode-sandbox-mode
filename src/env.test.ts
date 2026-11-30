import { describe, expect, test } from "bun:test";
import { envMatches, forwardedEnv, isValidEnvPattern } from "./env.ts";

const source = {
  PATH: "/usr/bin",
  LANG: "en_US.UTF-8",
  AWS_SECRET_ACCESS_KEY: "secret",
  AWS_REGION: "eu-west-1",
  GITHUB_TOKEN: "t",
  NODE_EXTRA_CA_CERTS: "/ca.crt",
  OPENCODE_SERVER_PASSWORD: "pw",
  "BAD-NAME": "x",
  EMPTY: undefined,
};

describe("env forwarding", () => {
  test("patterns: exact, prefix, suffix, contains, everything; case-sensitive", () => {
    expect(envMatches("AWS_REGION", ["AWS_*"])).toBe(true);
    expect(envMatches("MY_TOKEN", ["*_TOKEN"])).toBe(true);
    expect(envMatches("MY_TOKEN", ["*TOKE*"])).toBe(true);
    expect(envMatches("MY_TOKEN", ["MY_TOKEN"])).toBe(true);
    expect(envMatches("MY_TOKEN", ["my_token"])).toBe(false);
    expect(envMatches("MY_TOKEN_2", ["MY_TOKEN"])).toBe(false);
    expect(envMatches("ANYTHING", ["*"])).toBe(true);
  });

  test("valid patterns only have * at the start or end", () => {
    for (const ok of ["A", "AWS_*", "*_TOKEN", "*MID*", "*"]) expect(isValidEnvPattern(ok)).toBe(true);
    for (const bad of ["", "A*B", "A-B", "1A", "A B", "**"]) expect(isValidEnvPattern(bad)).toBe(false);
  });

  test("off passes the baseline and the global list only", () => {
    const env = forwardedEnv(source, { mode: "off", allow: ["AWS_*"], deny: [], always: ["NODE_EXTRA_CA_CERTS"] });
    expect(Object.keys(env).sort()).toEqual(["LANG", "NODE_EXTRA_CA_CERTS", "PATH"]);
  });

  test("allow adds its matches", () => {
    const env = forwardedEnv(source, { mode: "allow", allow: ["AWS_REGION"], deny: ["AWS_*"], always: [] });
    expect(Object.keys(env).sort()).toEqual(["AWS_REGION", "LANG", "PATH"]);
  });

  test("deny passes everything but its matches; the baseline stays, and OpenCode's own variables never go", () => {
    const env = forwardedEnv(source, { mode: "deny", allow: [], deny: ["AWS_*", "*_TOKEN", "PATH"], always: [] });
    expect(Object.keys(env).sort()).toEqual(["LANG", "NODE_EXTRA_CA_CERTS", "PATH"]);
  });

  test("a project blacklist wins over the global list", () => {
    const env = forwardedEnv(source, { mode: "deny", allow: [], deny: ["NODE_EXTRA_CA_CERTS"], always: ["NODE_EXTRA_CA_CERTS"] });
    expect(env.NODE_EXTRA_CA_CERTS).toBeUndefined();
  });
});
