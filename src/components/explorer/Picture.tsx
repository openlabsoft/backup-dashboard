import type { ExploreEntry } from "@/lib/explore-types";
import { Tiny } from "../Egg";
import Mark from "../Mark";
import { driveOf } from "./words";
import { Folder, Other } from "./signs";

// What stands in front of a name.
export default function Picture({ of, size = 23 }: { of: ExploreEntry; size?: number }) {
  if (of.file) return <Tiny of={of.file.shape} />;
  return of.folder ? <Folder size={size} /> : <Other size={size - 2} />;
}
export const StoreMark = ({ cloud, size = 17 }: { cloud?: Parameters<typeof driveOf>[0]; size?: number }) => <Mark drive={cloud && driveOf(cloud)} size={size} />;
