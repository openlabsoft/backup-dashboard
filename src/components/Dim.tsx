import Guard from "./Guard";

// A field that is of no use with what is chosen stays where it is, and keeps what was typed.
export default function Dim({ off, children }: { off: boolean; children: React.ReactNode }) {
  return <div><Guard reason={off && "지원 안 함"}>{children}</Guard></div>;
}
