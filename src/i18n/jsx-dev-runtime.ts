import * as react from "react/jsx-dev-runtime";
import { jsx, jsxs } from "./jsx-runtime";

export const Fragment = react.Fragment;
export const jsxDEV = (type: React.ElementType, props: unknown, key: React.Key | undefined, many: boolean) => (many ? jsxs : jsx)(type, props, key);
