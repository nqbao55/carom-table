import assert from "node:assert/strict";
import test from "node:test";
import { decodeJwtPayload, userFromGoogleCredential, userInitials } from "../src/auth.js";

function fakeJwt(payload) {
  const b64url = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  return `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url(payload)}.sig`;
}

test("decodeJwtPayload handles UTF-8 Vietnamese Google profiles", () => {
  const token = fakeJwt({
    sub: "1234567890",
    name: "Nguyễn Quốc Bảo",
    email: "nqbao.dev@gmail.com",
    picture: "https://lh3.googleusercontent.com/a/example",
  });
  const payload = decodeJwtPayload(token);
  assert.equal(payload.name, "Nguyễn Quốc Bảo");
  assert.equal(payload.email, "nqbao.dev@gmail.com");
});

test("userFromGoogleCredential builds a non-demo Google user object", () => {
  const token = fakeJwt({
    sub: "abc-123",
    name: "Khoa Nguyễn",
    email: "Khoa.Nguyen@Gmail.com",
    picture: "https://lh3.googleusercontent.com/a/avatar",
  });
  const user = userFromGoogleCredential(token);
  assert.equal(user.name, "Khoa Nguyễn");
  assert.equal(user.email, "khoa.nguyen@gmail.com");
  assert.equal(user.initials, "KN");
  assert.equal(user.provider, "google");
  assert.equal(user.demo, false);
  assert.equal(user.picture, "https://lh3.googleusercontent.com/a/avatar");
});

test("userInitials falls back cleanly on single names or emails", () => {
  assert.equal(userInitials("Bảo", "bao@gmail.com"), "BẢ");
  assert.equal(userInitials("", "alex@gmail.com"), "AL");
});
