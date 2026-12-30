import { createContext, useContext } from "react";
import { cloudName } from "@/lib/steps";
import type { DepotView, PcView } from "@/lib/types";
import { systemOf } from "./me";

// The stores that all backups of a PC can use, by the id of the PC. None for one with an older version.
export const StorePcs = createContext<PcView[]>([]);
export const Depots = createContext<Record<string, DepotView[] | undefined>>({});
export const useDepots = (pc = "") => useContext(Depots)[pc] ?? [];
// Those for copies are a list of their own. An older version has one list for both.
export const isCopy = ({ copy }: Pick<DepotView, "copy">) => copy === true;
export const canTake = (one: Pick<DepotView, "copy">, copy: boolean) => one.copy === undefined || one.copy === copy;
// The PC that fields belong to when several are on the page at once.
export const Pc = createContext<{ pc: string } | undefined>(undefined);

export const kindOf = ({ drive }: Pick<DepotView, "drive">) => (drive ? cloudName(drive) : "폴더");
export const whereIs = ({ dest, drive }: Pick<DepotView, "dest" | "drive">) => (drive ? drive.folder : dest);
export const join = (at: string, sub: string, pc?: string, cloud = false) => { const slash = cloud || systemOf({ pc }) !== "windows" ? "/" : "\\"; return `${at.replace(/[\\/]+$/, "")}${slash}${sub}`; };
