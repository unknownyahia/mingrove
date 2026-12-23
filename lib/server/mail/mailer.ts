import nodemailer, { type Transporter } from "nodemailer"
import { getConfig } from "../config"
import { log } from "../observability/logger"

// Mail transport (MINGROVE section 6.1): SMTP in Compose and hosted
// environments (Mailpit locally), "log" for development without SMTP and
// "memory" for tests. Messages are plain text with links built from APP_URL.

export interface MailMessage {
    to: string
    subject: string
    text: string
}

const memoryOutbox: MailMessage[] = []

// Test hook: messages delivered by the memory driver, oldest first.
export function outbox(): MailMessage[] {
    return memoryOutbox
}

let transport: Transporter | null = null

export async function sendMail(message: MailMessage): Promise<void> {
    const config = getConfig()
    switch (config.MAIL_DRIVER) {
        case "memory":
            memoryOutbox.push(message)
            return
        case "log":
            // Never log the body: it carries one-time links.
            log.info("mail (log driver)", { toDomain: message.to.split("@")[1], subject: message.subject })
            return
        case "smtp": {
            transport ??= nodemailer.createTransport({
                host: config.MAIL_HOST,
                port: config.MAIL_PORT,
                secure: config.MAIL_TLS,
                auth: config.MAIL_USER ? { user: config.MAIL_USER, pass: config.MAIL_PASSWORD ?? "" } : undefined
            })
            await transport.sendMail({ from: config.MAIL_FROM, to: message.to, subject: message.subject, text: message.text })
            return
        }
    }
}
