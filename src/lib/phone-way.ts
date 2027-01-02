import type { PhoneWay } from "./types";

// How a phone is connected. ip: by an address of this PC at home; own: by one that somebody wrote down; web: by a domain. For the phone both of the first are the same way.
export type PhoneRoad = "cloud" | "ip" | "own" | "web";

// An address that somebody wrote down is one of a network at home, or else that of the router: then phones come from outside, by the port for phones alone.
export const isHome = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
export const isFar = (own?: string) => !!own && !isHome(own);
// Which ways are on for phones that come to this PC themselves, without Firebase.
export const ownOn = (way?: Pick<PhoneWay, "ip">) => !!way?.ip?.own && (way.ip.ownOn ?? way.ip.on); // before they were two, both had one switch
export const homeOn = (way?: Pick<PhoneWay, "ip">) => !!way?.ip?.on || ownOn(way) && !isFar(way!.ip!.own); // by the port of the dashboard, in the same network
export const outOn = (way?: Pick<PhoneWay, "ip" | "web">) => !!way?.web?.on || ownOn(way) && isFar(way!.ip!.own); // by the port for phones alone
export const selfOn = (way?: Pick<PhoneWay, "ip" | "web">) => homeOn(way) || outOn(way);