import type { Drive } from "@/lib/types";

// What is chosen in the field for the place: a folder, Google Drive or one of the others.
export const storeOf = ({ drive }: { drive?: Drive }): string => drive?.s3?.kind ?? (drive ? "drive" : "folder");
