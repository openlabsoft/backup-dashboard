import { type ArgumentsHost, Catch, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";

// Every message of an error is written for the person at the page.
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const { message, status, getStatus } = e as Error & { status?: number; getStatus?: () => number };
    host.switchToHttp().getResponse<Response>().status(getStatus?.call(e) ?? status ?? 400).json({ error: message });
  }
}
