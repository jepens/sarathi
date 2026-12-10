'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, MessageCircleQuestion } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
    MAX_QA_ANSWER_CHARS,
    MAX_QA_QUESTION_CHARS,
    normalizeQaAnswer,
    normalizeQaQuestion,
    TEAM_ANSWERS_TITLE,
} from '@/lib/knowledge/team-answers';
import type { TeamQuestionStatus } from '@/lib/whatsapp/team-question';

// The questions the AI passed to the team (ask_team), on the Knowledge Base
// page: the team writes the answer once and it becomes an entry of the
// document "Tanya jawab pelanggan", so the AI can answer it next time.
// Nothing here is sent to the customer; the team replies in the chat as before.

interface TeamQuestion {
    id: string;
    question: string;
    status: TeamQuestionStatus;
    created_at: string;
    handled_at: string | null;
    phone_number: string;
    contact_name: string | null;
    /** The team's reply in the chat after the question: a draft answer. */
    team_reply: string | null;
}

type Counts = Record<TeamQuestionStatus, number>;

const FILTERS: { status: TeamQuestionStatus; label: string }[] = [
    { status: 'new', label: 'Baru' },
    { status: 'answered', label: 'Sudah di KB' },
    { status: 'ignored', label: 'Diabaikan' },
];

const EMPTY_TEXT: Record<TeamQuestionStatus, string> = {
    new: 'Tidak ada pertanyaan baru. Saat AI tidak menemukan jawaban dan meneruskan pertanyaan ke tim, pertanyaannya muncul di sini.',
    answered: 'Belum ada pertanyaan yang disimpan ke Knowledge Base.',
    ignored: 'Tidak ada pertanyaan yang diabaikan.',
};

/** How many rows show before "Tampilkan semua". */
const COLLAPSED_ROWS = 5;

function formatDate(iso: string): string {
    return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(iso));
}

async function readError(res: Response, fallback: string): Promise<string> {
    try {
        const body = (await res.json()) as { error?: unknown };
        return typeof body.error === 'string' && body.error ? body.error : fallback;
    } catch {
        return fallback;
    }
}

export function TeamQuestions({ onSaved }: { onSaved?: () => void }) {
    const [questions, setQuestions] = useState<TeamQuestion[]>([]);
    const [counts, setCounts] = useState<Counts>({ new: 0, answered: 0, ignored: 0 });
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [filter, setFilter] = useState<TeamQuestionStatus>('new');
    const [showAll, setShowAll] = useState(false);
    // The one question being answered, with its form.
    const [openId, setOpenId] = useState<string | null>(null);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState('');
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/knowledge/questions', { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = (await res.json()) as { questions?: TeamQuestion[]; counts?: Counts };
            setQuestions(data.questions ?? []);
            setCounts(data.counts ?? { new: 0, answered: 0, ignored: 0 });
            setFailed(false);
        } catch (error) {
            console.error('Error fetching team questions:', error);
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const openForm = (q: TeamQuestion) => {
        setOpenId(q.id);
        setQuestion(q.question);
        setAnswer(q.team_reply ? normalizeQaAnswer(q.team_reply) : '');
    };

    const act = async (id: string, body: Record<string, unknown>, done: string, fallback: string) => {
        setBusyId(id);
        try {
            const res = await fetch('/api/knowledge/questions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, ...body }),
            });
            if (!res.ok) {
                toast.error(await readError(res, fallback));
                // The status may have changed under us (a teammate, or a save
                // whose mark failed): show what the server has now.
                if (res.status === 409 || res.status === 500) await load();
                return false;
            }
            toast.success(done);
            await load();
            return true;
        } catch (error) {
            console.error('Error updating team question:', error);
            toast.error(fallback);
            return false;
        } finally {
            setBusyId(null);
        }
    };

    const save = async (id: string) => {
        const ok = await act(
            id,
            { action: 'save', question, answer },
            'Jawaban disimpan ke Knowledge Base',
            'Gagal menyimpan jawaban. Silakan coba lagi.',
        );
        if (ok) {
            setOpenId(null);
            onSaved?.();
        }
    };

    const questionLength = normalizeQaQuestion(question).length;
    const answerLength = normalizeQaAnswer(answer).length;
    const formValid =
        questionLength > 0 &&
        questionLength <= MAX_QA_QUESTION_CHARS &&
        answerLength > 0 &&
        answerLength <= MAX_QA_ANSWER_CHARS;

    const rows = questions.filter((q) => q.status === filter);
    const visible = showAll ? rows : rows.slice(0, COLLAPSED_ROWS);

    return (
        <section className="space-y-4" aria-labelledby="team-questions-heading">
            <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 id="team-questions-heading" className="text-xl font-semibold">
                        Pertanyaan belum terjawab
                    </h2>
                    {counts.new > 0 && <Badge>{counts.new} baru</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">
                    Pertanyaan pelanggan yang diteruskan AI ke tim karena jawabannya belum ada di Knowledge Base.
                    Tulis jawabannya sekali di sini, dan AI bisa menjawab sendiri saat pertanyaan serupa datang lagi.
                </p>
            </div>

            {loading ? (
                <div className="flex items-center justify-center p-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            ) : failed ? (
                <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground" role="alert">
                    Daftar pertanyaan gagal dimuat.{' '}
                    <Button
                        variant="link"
                        className="h-auto p-0"
                        onClick={() => {
                            setLoading(true);
                            load();
                        }}
                    >
                        Coba lagi
                    </Button>
                </div>
            ) : questions.length === 0 ? (
                <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">{EMPTY_TEXT.new}</div>
            ) : (
                <>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Saring pertanyaan">
                        {FILTERS.map((f) => (
                            <Button
                                key={f.status}
                                type="button"
                                size="sm"
                                variant={filter === f.status ? 'default' : 'outline'}
                                aria-pressed={filter === f.status}
                                onClick={() => {
                                    setFilter(f.status);
                                    setShowAll(false);
                                    setOpenId(null);
                                }}
                            >
                                {f.label} ({counts[f.status]})
                            </Button>
                        ))}
                    </div>

                    {rows.length === 0 ? (
                        <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
                            {EMPTY_TEXT[filter]}
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {visible.map((q) => {
                                const busy = busyId === q.id;
                                const open = openId === q.id;
                                return (
                                    <li key={q.id} className="space-y-3 rounded-lg border bg-muted/30 p-4">
                                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                            <div className="flex min-w-0 flex-1 items-start gap-3">
                                                {q.status === 'answered' ? (
                                                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                                                ) : (
                                                    <MessageCircleQuestion className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                                                )}
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <p className="break-words text-sm font-medium">{q.question}</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {q.contact_name || q.phone_number} • {formatDate(q.created_at)} •{' '}
                                                        <Link
                                                            href={`/dashboard/chats?phone=${encodeURIComponent(q.phone_number)}`}
                                                            className="underline underline-offset-2 hover:text-foreground"
                                                        >
                                                            Buka chat
                                                        </Link>
                                                    </p>
                                                    {q.status === 'answered' && (
                                                        <p className="text-xs text-muted-foreground">
                                                            Tersimpan di dokumen &quot;{TEAM_ANSWERS_TITLE}&quot;
                                                            {q.handled_at ? ` • ${formatDate(q.handled_at)}` : ''}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {q.status === 'new' && !open && (
                                                <div className="flex shrink-0 flex-wrap gap-2 pl-8 sm:pl-0">
                                                    <Button type="button" size="sm" disabled={busy} onClick={() => openForm(q)}>
                                                        Jawab
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            act(
                                                                q.id,
                                                                { action: 'ignore' },
                                                                'Pertanyaan diabaikan',
                                                                'Gagal memperbarui pertanyaan. Silakan coba lagi.',
                                                            )
                                                        }
                                                    >
                                                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                                        Abaikan
                                                    </Button>
                                                </div>
                                            )}

                                            {q.status === 'ignored' && (
                                                <div className="shrink-0 pl-8 sm:pl-0">
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            act(
                                                                q.id,
                                                                { action: 'reopen' },
                                                                'Pertanyaan dikembalikan ke Baru',
                                                                'Gagal memperbarui pertanyaan. Silakan coba lagi.',
                                                            )
                                                        }
                                                    >
                                                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                                        Kembalikan ke Baru
                                                    </Button>
                                                </div>
                                            )}
                                        </div>

                                        {open && (
                                            <form
                                                className="space-y-3 pl-8"
                                                onSubmit={(e) => {
                                                    e.preventDefault();
                                                    if (formValid && !busy) save(q.id);
                                                }}
                                            >
                                                <div className="space-y-1.5">
                                                    <Label htmlFor={`question-${q.id}`}>Pertanyaan</Label>
                                                    <Textarea
                                                        id={`question-${q.id}`}
                                                        rows={2}
                                                        className="min-h-0"
                                                        value={question}
                                                        onChange={(e) => setQuestion(e.target.value)}
                                                        disabled={busy}
                                                    />
                                                </div>
                                                <div className="space-y-1.5">
                                                    <Label htmlFor={`answer-${q.id}`}>Jawaban</Label>
                                                    <Textarea
                                                        id={`answer-${q.id}`}
                                                        rows={4}
                                                        value={answer}
                                                        onChange={(e) => setAnswer(e.target.value)}
                                                        placeholder="Tulis jawaban yang berlaku untuk semua pelanggan."
                                                        disabled={busy}
                                                        autoFocus
                                                    />
                                                    <p
                                                        className={cn(
                                                            'text-xs text-muted-foreground',
                                                            (answerLength > MAX_QA_ANSWER_CHARS ||
                                                                questionLength > MAX_QA_QUESTION_CHARS) &&
                                                                'text-destructive',
                                                        )}
                                                    >
                                                        Pertanyaan {questionLength}/{MAX_QA_QUESTION_CHARS} karakter • Jawaban{' '}
                                                        {answerLength}/{MAX_QA_ANSWER_CHARS} karakter
                                                    </p>
                                                </div>
                                                {q.team_reply && (
                                                    <p className="text-xs text-muted-foreground">
                                                        Jawaban di atas adalah draf dari balasan tim di chat ini. Periksa dulu
                                                        sebelum disimpan.
                                                    </p>
                                                )}
                                                <p className="text-xs text-muted-foreground">
                                                    Pertanyaan dan jawaban ini akan dipakai AI untuk semua pelanggan. Hapus
                                                    nama, nomor, atau data pribadi pelanggan sebelum menyimpan.
                                                </p>
                                                <div className="flex flex-wrap gap-2">
                                                    <Button type="submit" size="sm" disabled={!formValid || busy}>
                                                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                                        Simpan ke Knowledge Base
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="ghost"
                                                        disabled={busy}
                                                        onClick={() => setOpenId(null)}
                                                    >
                                                        Batal
                                                    </Button>
                                                </div>
                                            </form>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {rows.length > COLLAPSED_ROWS && !showAll && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                            Tampilkan semua ({rows.length})
                        </Button>
                    )}
                </>
            )}
        </section>
    );
}
