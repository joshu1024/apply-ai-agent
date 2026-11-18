import { describe, it, expect } from "vitest";
import { assertSafeUrl, isBlockedIp } from "../utils/ssrf.js";

describe("isBlockedIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.5", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1"])(
    "blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));
  it.each(["8.8.8.8", "93.184.216.34"])("allows %s", (ip) => expect(isBlockedIp(ip)).toBe(false));
});

describe("assertSafeUrl", () => {
  it.each([
    "ftp://example.com/job", "file:///etc/passwd", "https://user:pw@example.com/",
    "http://example.com:8080/", "http://localhost/", "http://127.0.0.1/", "http://[::1]/",
    "http://0x7f000001/", "http://2130706433/", "http://169.254.169.254/latest/meta-data/",
  ])("rejects %s", (u) => expect(() => assertSafeUrl(u)).toThrow());
  it("accepts a normal https URL", () => expect(assertSafeUrl("https://example.com/careers/1").hostname).toBe("example.com"));
});