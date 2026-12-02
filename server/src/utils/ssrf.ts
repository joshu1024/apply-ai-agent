import { AppError } from "./AppError.js";
import net, { LookupFunction } from "node:net"
import dns from "node:dns";
import {Agent} from "undici"

export const fetchError =()=>
    new AppError(422,"We couldn't fetch that page. Check the link or paste job text");

const blocked = new net.BlockList();

const v4:[string,number][]= [
   ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
]
v4.forEach(([a,p])=>blocked.addSubnet(a,p,"ipv4"));
blocked.addAddress("::","ipv6");
blocked.addAddress("::1","ipv6");
blocked.addSubnet("fc00::",7,"ipv6");
blocked.addSubnet("fe80::",10,"ipv6");
blocked.addSubnet("ff00::",8,"ipv6");

export const isBlockedIp =(ip:string)=> blocked.check(ip,net.isIPv6(ip) ? "ipv6" : "ipv4");
export const assertSafeUrl = (raw: string): URL => {
  let url: URL;
  try { url = new URL(raw); } catch { throw fetchError(); }
  if (!["http:", "https:"].includes(url.protocol)) throw fetchError();
  if (url.username || url.password) throw fetchError();
  if (url.port && !["80", "443"].includes(url.port)) throw fetchError();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && isBlockedIp(host)) throw fetchError();
  if (host === "localhost" || /\.(localhost|local|internal)$/.test(host)) throw fetchError();
  return url;
};

const guardedLookup: LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return cb(err, "");
    const addrs = Array.isArray(address) ? address.map((a) => a.address) : [address];
    if (addrs.some((a) => isBlockedIp(a))) {
      const blockedErr: NodeJS.ErrnoException = new Error("blocked address");
      blockedErr.code = "EBLOCKED";
      return cb(blockedErr, "");
    }
    cb(null, address, family);
  });
};

export const guardedDispatcher = new Agent({connect:{lookup:guardedLookup}})