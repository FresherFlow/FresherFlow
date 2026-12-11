'use client';
/* eslint-disable shadcn/no-restyle -- the Select trigger needs the same 48px
   touch height as the neighbouring inputs; ContributeSheet owns the same
   exception for its triggers. */

import { useState } from 'react';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Textarea } from '@/ui/Textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/Select';

/**
 * Contact form that hands off to the visitor's own email app.
 *
 * There is no contact-form backend to fake a send against, so submitting
 * composes a pre-filled email to the right team address and opens the
 * visitor's mail client with it ready. The topic picks the destination:
 * privacy requests go to the privacy address, partnerships to hello@,
 * everything else (including listing reports) to support@.
 */

const TOPICS = [
    { id: 'support', label: 'General support', to: 'support@fresherflow.in' },
    { id: 'privacy', label: 'Privacy request', to: 'privacy@fresherflow.in' },
    { id: 'partnership', label: 'Business & partnerships', to: 'hello@fresherflow.in' },
    { id: 'listing', label: 'Report a listing', to: 'support@fresherflow.in' },
] as const;

type TopicId = (typeof TOPICS)[number]['id'];

const labelClass = 'block text-sm font-semibold text-foreground';

export function ContactForm() {
    const [topic, setTopic] = useState<TopicId>('support');
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [message, setMessage] = useState('');

    const activeTopic = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];

    const handleSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        const subject = `[FresherFlow] ${activeTopic.label}${name.trim() ? ` — ${name.trim()}` : ''}`;
        const body = [
            name.trim() ? `Name: ${name.trim()}` : null,
            email.trim() ? `Email: ${email.trim()}` : null,
            '',
            message.trim(),
        ]
            .filter((line) => line !== null)
            .join('\n');
        window.location.href = `mailto:${activeTopic.to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                    <label htmlFor="contact-topic" className={labelClass}>
                        Topic
                    </label>
                    <Select value={topic} onValueChange={(value) => setTopic(value as TopicId)}>
                        <SelectTrigger id="contact-topic" className="h-12 rounded-xl px-4">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {TOPICS.map((t) => (
                                <SelectItem key={t.id} value={t.id}>
                                    {t.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="space-y-2">
                    <label htmlFor="contact-name" className={labelClass}>
                        Your name
                    </label>
                    <Input
                        id="contact-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        className="h-12"
                    />
                </div>
            </div>

            <div className="space-y-2">
                <label htmlFor="contact-email" className={labelClass}>
                    Your email
                </label>
                <Input
                    id="contact-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-12"
                />
                <p className="text-xs text-muted-foreground">Your message goes to {activeTopic.to} — we reply to the email you enter here.</p>
            </div>

            <div className="space-y-2">
                <label htmlFor="contact-message" className={labelClass}>
                    Message
                </label>
                <Textarea
                    id="contact-message"
                    required
                    rows={6}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="What can we help with?"
                />
            </div>

            <div className="sm:inline-block sm:w-56">
                <Button type="submit" className="w-full">
                    Compose email
                </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
                This opens your email app with the message ready to send to {activeTopic.to}.
                Nothing is stored by this page.
            </p>
        </form>
    );
}