import type { ExploreCloud } from "./explore-types";
import type { S3 } from "./types";

// The address at which the website of a cloud shows a folder or a file, for one who is signed in there. Nothing is shared by it, and no key is in it.
// The others have none that can be told from what is known here: Azure and Backblaze want numbers of their own, and for the rest none is documented.
export const hasLink = ({ kind }: Pick<ExploreCloud, "kind">) => ["google", "onedrive", "dropbox", "aws"].includes(kind);
export const googleLink = (id: string, file: boolean) => (file ? `https://drive.google.com/file/d/${id}/view` : `https://drive.google.com/drive/folders/${id}`);

// key: the way from the top of the bucket or of the account
export function webLink({ kind, region, bucket }: Pick<S3, "kind" | "region" | "bucket">, key: string, file: boolean): string | undefined {
  const parts = key.split("/").filter(Boolean), slashed = (some: string[]) => some.map((one) => `/${encodeURIComponent(one)}`).join("");
  if (kind === "dropbox") return file ? `https://www.dropbox.com/home${slashed(parts.slice(0, -1))}?preview=${encodeURIComponent(parts.at(-1) ?? "")}` : `https://www.dropbox.com/home${slashed(parts)}`;
  if (kind !== "aws" || /^(cn|us-gov|us-iso)/.test(region)) return; // those parts of Amazon have another website
  const prefix = parts.length ? `&prefix=${encodeURIComponent(parts.join("/") + (file ? "" : "/"))}` : "";
  return `https://${region}.console.aws.amazon.com/s3/${file ? "object" : "buckets"}/${bucket}?region=${region}${prefix}`;
}
