'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';

// Auth field. The colours are theme tokens, which the `.q-landing` scope on the
// auth shell points at the Qissah palette (raised night-blue surface, turmeric
// focus). The dark: class repeats the surface because the shared Input sets its
// own dark-mode background, and these pages look the same in both app themes.
export const FIELD =
    'h-11 border-input bg-secondary/60 dark:bg-secondary/60 text-foreground ' +
    'placeholder:text-muted-foreground/60 focus-visible:border-primary/60 focus-visible:ring-primary/25';

export function FormAlert({
    kind,
    children,
}: {
    kind: 'error' | 'success';
    children: React.ReactNode;
}) {
    const error = kind === 'error';
    const Icon = error ? AlertCircle : CheckCircle2;
    return (
        <div
            className={`flex items-start gap-2.5 rounded-md border p-3 text-sm ${
                error
                    ? 'border-[#F87171]/30 bg-[#F87171]/10 text-[#F87171]'
                    : 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
            }`}
        >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{children}</span>
        </div>
    );
}

export function PasswordInput({
    id,
    value,
    onChange,
    autoComplete,
    invalid,
    placeholder,
}: {
    id: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    autoComplete: string;
    invalid?: boolean;
    placeholder?: string;
}) {
    const [show, setShow] = useState(false);
    return (
        <div className="relative">
            <Input
                id={id}
                type={show ? 'text' : 'password'}
                value={value}
                onChange={onChange}
                autoComplete={autoComplete}
                placeholder={placeholder}
                aria-invalid={invalid}
                className={`${FIELD} pr-10`}
                required
            />
            <button
                type="button"
                tabIndex={-1}
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
            >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
        </div>
    );
}

// The one bold action on each auth page, drawn like the landing page's button
// (components/landing/wa-button.tsx): turmeric, slightly darker at the foot.
// The transparent classes drop the shared Button's flat fill and its hover fill
// so the gradient shows.
export const CTA =
    'h-11 w-full rounded-lg bg-transparent bg-linear-to-b from-primary to-primary/75 text-base font-semibold ' +
    'text-primary-foreground shadow-sm hover:bg-transparent hover:opacity-90 disabled:opacity-50';
