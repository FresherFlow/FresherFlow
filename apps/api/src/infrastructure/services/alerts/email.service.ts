import { logger, env } from '@fresherflow/utils';
import { enqueueEmail } from '@fresherflow/queue';

const HTML_ESCAPES: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/**
 * HTML-escape an interpolated value in a single pass (& cannot double-escape
 * the replacements it produces). Listing titles, company names, and display
 * names are user/scraper-controlled and land in every template below.
 */
function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/**
 * Minimal Email Service
 * Now refactored to use BullMQ for background processing.
 */
export class EmailService {
    /**
     * Helper to push to queue
     */
    private static async pushToQueue(to: string, subject: string, html: string): Promise<void> {
        if (!env.ENABLE_EMAIL_SENDING) {
            logger.info(`[SUPPRESSED] Email sending is disabled via ENABLE_EMAIL_SENDING. Skipping queue for ${to}: ${subject}`);
            return;
        }

        if (env.NODE_ENV !== 'production') {
            logger.info(`[DEV] Email queued for ${to}: ${subject}`);
        }

        try {
            await enqueueEmail({ to, subject, html });
            logger.debug(`Email job added to queue for ${to}`);
        } catch (error) {
            logger.error(`Failed to add email job to queue for ${to}:`, error);
            // In production, we might want to throw if the queue is critical
            if (env.NODE_ENV === 'production') {
                throw new Error('Failed to queue email notification');
            }
        }
    }

    /**
     * Send an OTP code to a user's email
     */
    static async sendOtp(email: string, code: string): Promise<void> {
        if (env.NODE_ENV !== 'production') {
            logger.info(`\n${'='.repeat(40)}\n🔑 DEV OTP for ${email}: ${code}\n${'='.repeat(40)}\n`);
        }

        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <h2 style="color: #333; text-align: center;">FresherFlow Verification</h2>
                <p style="font-size: 16px; color: #666; text-align: center;">To access your professional feed, please use the verification code below:</p>
                <div style="background: #f4f4f4; padding: 20px; text-align: center; border-radius: 5px; margin: 20px 0;">
                    <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #000;">${escapeHtml(code)}</span>
                </div>
                <p style="font-size: 14px; color: #999; text-align: center;">This code will expire in 10 minutes.</p>
                <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;" />
                <p style="font-size: 12px; color: #bbb; text-align: center;">If you didn't request this, you can safely ignore this email.</p>
            </div>
        `;

        await this.pushToQueue(email, `${code} is your FresherFlow verification code`, html);
    }

    /**
     * Send a Magic Link to a user's email
     */
    static async sendMagicLink(email: string, link: string): Promise<void> {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <h2 style="color: #333; text-align: center;">Login to FresherFlow</h2>
                <p style="font-size: 16px; color: #666; text-align: center;">Click the button below to log into your account. This link will expire in 15 minutes.</p>
                <div style="text-align: center; margin: 30px 0;">
                    <a href="${escapeHtml(link)}" style="background: #000; color: #fff; padding: 15px 30px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block;">Login to Dashboard</a>
                </div>
                <p style="font-size: 12px; color: #999; text-align: center;">If the button above doesn't work, copy and paste this link into your browser:</p>
                <p style="font-size: 12px; color: #007bff; text-align: center; word-break: break-all;">${escapeHtml(link)}</p>
                <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;" />
                <p style="font-size: 12px; color: #bbb; text-align: center;">If you didn't request this, you can safely ignore this email.</p>
            </div>
        `;

        await this.pushToQueue(email, `Login to FresherFlow`, html);
    }

    static async sendOpportunityDigest(
        email: string,
        fullName: string | null | undefined,
        opportunities: Array<{ title: string; company: string; location?: string | null; applyUrl: string }>
    ): Promise<void> {
        if (opportunities.length === 0) return;

        const greeting = fullName ? `Hi ${escapeHtml(fullName)},` : 'Hi,';
        const rows = opportunities
            .slice(0, 8)
            .map((item) => `<li style="margin: 8px 0;"><a href="${escapeHtml(item.applyUrl)}" style="color:#0b3b8f;text-decoration:none;"><strong>${escapeHtml(item.title)}</strong></a> at ${escapeHtml(item.company)}${item.location ? ` (${escapeHtml(item.location)})` : ''}</li>`)
            .join('');

        const html = `
            <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <p style="font-size: 15px; color: #333;">${greeting}</p>
                <h2 style="color: #111; margin: 8px 0 12px;">Today's relevant opportunities</h2>
                <ul style="padding-left: 18px; color: #333;">${rows}</ul>
                <p style="font-size: 13px; color: #666; margin-top: 16px;">Open FresherFlow to see full details and save opportunities.</p>
            </div>
        `;

        await this.pushToQueue(email, `Your FresherFlow matches (${opportunities.length})`, html);
    }

    static async sendClosingSoonAlert(
        email: string,
        fullName: string | null | undefined,
        payload: { title: string; company: string; expiresText: string; applyUrl: string }
    ): Promise<void> {
        const greeting = fullName ? `Hi ${escapeHtml(fullName)},` : 'Hi,';

        const html = `
            <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <p style="font-size: 15px; color: #333;">${greeting}</p>
                <h2 style="color: #111; margin: 8px 0 12px;">Application closing soon</h2>
                <p style="font-size: 15px; color: #333; margin: 8px 0;">
                    <strong>${escapeHtml(payload.title)}</strong> at ${escapeHtml(payload.company)}
                </p>
                <p style="font-size: 14px; color: #aa1f1f; margin: 8px 0 14px;">${escapeHtml(payload.expiresText)}</p>
                <a href="${escapeHtml(payload.applyUrl)}" style="background:#08183d;color:#fff;padding:10px 14px;border-radius:6px;text-decoration:none;display:inline-block;">Open listing</a>
            </div>
        `;

        await this.pushToQueue(email, `Closing soon: ${payload.title}`, html);
    }

    /**
     * Send new job alert (instant notification)
     */
    static async sendNewJobAlert(
        email: string,
        fullName: string | null,
        data: { title: string; company: string; location: string | null; applyUrl: string }
    ): Promise<void> {
        const greeting = fullName ? `Hello ${escapeHtml(fullName.split(' ')[0])}` : 'Hello';

        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <h2 style="color: #333; text-align: center;">🎯 New Job Alert</h2>
                <p style="font-size: 16px; color: #666; text-align: center;">${greeting},</p>
                <p style="font-size: 16px; color: #666; text-align: center;">A new opportunity matching your profile has just been posted!</p>
                <div style="background: #f4f4f4; padding: 20px; border-radius: 5px; margin: 20px 0;">
                    <h3 style="margin-top: 0; color: #000;">${escapeHtml(data.title)}</h3>
                    <p style="color: #666; margin: 5px 0;"><strong>Company:</strong> ${escapeHtml(data.company)}</p>
                    <p style="color: #666; margin: 5px 0;"><strong>Location:</strong> ${escapeHtml(data.location || 'Multiple locations')}</p>
                </div>
                <div style="text-align: center; margin: 30px 0;">
                    <a href="${escapeHtml(data.applyUrl)}" style="display: inline-block; background: #000; color: #fff; text-decoration: none; padding: 12px 30px; border-radius: 5px; font-weight: bold;">View & Apply</a>
                </div>
                <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;" />
                <p style="font-size: 12px; color: #bbb; text-align: center;">You're receiving this because you enabled instant job alerts in your preferences.</p>
            </div>
        `;                await this.pushToQueue(email, `🎯 New Job: ${data.title} at ${data.company}`, html);
    }

    /**
     * Application stage-change update (Phase 8 funnel notification).
     */
    static async sendApplicationUpdate(
        email: string,
        fullName: string | null | undefined,
        payload: { title: string; company: string; stage: string; outcome: string | null }
    ): Promise<void> {
        const greeting = fullName ? `Hi ${escapeHtml(fullName.split(' ')[0])},` : 'Hi,';
        const outcomeLine = payload.outcome ? `<p style="font-size: 14px; color: #333;">Outcome: ${escapeHtml(payload.outcome)}</p>` : '';

        const html = `
            <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <p style="font-size: 15px; color: #333;">${greeting}</p>
                <h2 style="color: #111; margin: 8px 0 12px;">Application update</h2>
                <p style="font-size: 15px; color: #333; margin: 8px 0;">
                    <strong>${escapeHtml(payload.title)}</strong> at ${escapeHtml(payload.company)} moved to <strong>${escapeHtml(payload.stage)}</strong>.
                </p>
                ${outcomeLine}
                <p style="font-size: 13px; color: #666;">Track the full history from your applications dashboard.</p>
            </div>
        `;

        await this.pushToQueue(email, `Application update: ${payload.title} — ${payload.stage}`, html);
    }

    /**
     * Nudge the owner that their recruiter boost is about to lapse.
     *
     * The page itself never goes offline, so the mail must not imply it does — the only
     * thing ending is directory placement. The CTA therefore points at the profile editor,
     * which is where the renewal lives, not at the public page.
     */
    static async sendProfileBoostReminder(
        email: string,
        fullName: string | null | undefined,
        payload: { username: string; pageUrl: string; boostUrl: string; daysLeft: number }
    ): Promise<void> {
        const greeting = fullName ? `Hi ${escapeHtml(fullName.split(' ')[0])},` : 'Hi,';
        const window =
            payload.daysLeft <= 1
                ? 'in less than a day'
                : `in ${payload.daysLeft} days`;

        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                <p style="font-size: 15px; color: #333;">${greeting}</p>
                <h2 style="color: #111; margin: 8px 0 12px;">Your recruiter boost ends ${window}</h2>
                <p style="font-size: 15px; color: #333; margin: 8px 0;">
                    <strong>${escapeHtml(payload.pageUrl)}</strong> stays online either way — the link keeps working.
                    What ends is your placement in the recruiter directory, where you sit in front of
                    recruiters who are actively hiring freshers.
                </p>
                <p style="font-size: 14px; color: #555; margin: 8px 0 16px;">
                    Re-boost from your profile and you go back to the top of the list. It takes a second.
                </p>
                <a href="${escapeHtml(payload.boostUrl)}" style="background:#08183d;color:#fff;padding:10px 14px;border-radius:6px;text-decoration:none;display:inline-block;">Re-boost my profile</a>
                <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;" />
                <p style="font-size: 12px; color: #bbb; text-align: center;">Do nothing and your page simply stops being promoted — it will not go offline.</p>
            </div>
        `;

        await this.pushToQueue(email, `Your FresherFlow recruiter boost ends ${window}`, html);
    }
}
