import { type ArgumentsHost, Catch, type ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";
import { fail, warn } from "../lib/log";

// Every message of an error is written for the person at the page.
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const { message, status, getStatus } = e as Error & { status?: number; getStatus?: () => number };
    const answer = getStatus?.call(e) ?? status ?? 400, { method, path, socket } = host.switchToHttp().getRequest<Request>();
    const route = path.replace(/(\/api\/jobs\/download\/)[^/]+/i, "$1…");
    // Only the stack: such an error can hold what was sent, and that has passwords in it.
    if (answer !== 404) (answer < 500 ? warn : fail)(`${method} ${route} from ${socket.remoteAddress}: ${answer}`, (e as Error).stack?.split("\n").slice(0, answer < 500 ? 3 : undefined).join("\n") ?? message);
    host.switchToHttp().getResponse<Response>().status(answer).json({ error: message });
  }
}
