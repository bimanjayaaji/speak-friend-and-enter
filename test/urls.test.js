import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SITES, findSite, parseDomain, patternsFor } from "../extension/lib/urls.js";

const id = (url) => findSite(url, DEFAULT_SITES)?.id ?? null;

test("covers domains, subdomains and youtu.be", () => {
  assert.equal(id("https://www.instagram.com/reels/x"), "instagram");
  assert.equal(id("http://instagram.com"), "instagram");
  assert.equal(id("https://m.youtube.com/shorts/abc?x=1#t"), "youtube");
  assert.equal(id("https://music.youtube.com/"), "youtube");
  assert.equal(id("https://youtu.be/abc"), "youtube");
  assert.equal(id("https://YOUTUBE.com./watch"), "youtube");
  assert.equal(id("https://youtube.com:8443/"), "youtube");
});

test("does not cover look-alikes, other schemes or garbage", () => {
  for (const url of [
    "https://notyoutube.com/", "https://youtube.com.evil.example/", "https://youtube.com@evil.example/",
    "https://evil.example/?u=https://youtube.com", "https://evil.example/youtube.com", "https://www.youtube-nocookie.com/embed/x",
    "javascript:alert(1)//youtube.com", "data:text/html,youtube.com", "ftp://youtube.com/", "file:///youtube.com",
    "moz-extension://youtube.com/", "//youtube.com", "youtube.com", "", null, undefined,
  ]) assert.equal(id(url), null, String(url));
});

test("only the exact host accounts.youtube.com is exempt", () => {
  for (const url of ["https://accounts.youtube.com/accounts/SetSID?x=1", "http://ACCOUNTS.youtube.com/", "https://user@accounts.youtube.com:443/"]) {
    assert.equal(id(url), null, url);
  }
  for (const url of [
    "https://youtube.com/", "https://www.youtube.com/", "https://m.youtube.com/", "https://account.youtube.com/",
    "https://accounts.youtube.com./", "https://x.accounts.youtube.com/", "https://www.accounts.youtube.com/",
    "https://myaccounts.youtube.com/", "https://accounts-youtube.youtube.com/", "https://accounts.www.youtube.com/",
    "https://accounts.youtube.com@www.youtube.com/", "https://www.youtube.com/accounts.youtube.com",
    "https://www.youtube.com/?u=https://accounts.youtube.com/", "https://www.youtube.com/#accounts.youtube.com", "https://accounts.youtu.be/",
  ]) assert.equal(id(url), "youtube", url);
  assert.equal(id("https://accounts.instagram.com/"), "instagram");
});

test("reads domains from what people paste", () => {
  assert.equal(parseDomain(" https://www.Reddit.com/r/all "), "reddit.com");
  assert.equal(parseDomain("news.ycombinator.com"), "news.ycombinator.com");
  assert.equal(parseDomain("bücher.example"), "xn--bcher-kva.example");
  assert.equal(parseDomain("www.com"), "www.com");
  for (const bad of ["", "com", "localhost", "a b.com", "192.168.1.1", "[::1]", "ftp://a.com", "*.com", null]) {
    assert.equal(parseDomain(bad), null, String(bad));
  }
});

test("patterns", () => {
  assert.deepEqual(patternsFor(["youtu.be"]), ["*://*.youtu.be/*"]);
});
