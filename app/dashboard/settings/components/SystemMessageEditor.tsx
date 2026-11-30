'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Loader2, Save, RefreshCw, FileText } from 'lucide-react';
import { buildPersonaPresets, type PersonaPresetKey } from '@/lib/ai/persona-presets';
import { SYNTHETIC_PERSONA_ID } from '@/lib/ai/persona-store';
import type { BusinessProfile } from '@/lib/settings/business-profile';

interface SystemMessage {
    id: string;
    name: string;
    content: string;
    is_active: boolean;
    description: string;
    created_at: string;
    updated_at: string;
}

// The presets are built from the org's own business profile (lib/ai/persona-presets.ts),
// so no org is offered another business's identity (F10).

interface SystemMessageEditorProps {
    profile: BusinessProfile;
    /** The org can book online meetings (its meetings feature is on, D40). */
    meetings: boolean;
}

export function SystemMessageEditor({ profile, meetings }: SystemMessageEditorProps) {
    const [systemMessage, setSystemMessage] = useState<SystemMessage | null>(null);
    const [content, setContent] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const templates = useMemo(() => buildPersonaPresets(profile, { meetings }), [profile, meetings]);

    const fetchSystemMessage = useCallback(async () => {
        try {
            setLoading(true);
            const response = await fetch('/api/system-message');

            if (!response.ok) {
                throw new Error('Failed to fetch system message');
            }

            const data = await response.json();
            setSystemMessage(data);
            setContent(data.content);
        } catch (error) {
            console.error('Error fetching system message:', error);
            toast.error('Gagal memuat Persona AI');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchSystemMessage();
    }, [fetchSystemMessage]);

    const handleSave = async () => {
        if (!systemMessage) return;

        try {
            setSaving(true);

            const response = await fetch('/api/system-message', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    id: systemMessage.id,
                    content,
                }),
            });

            if (!response.ok) {
                throw new Error('Failed to update system message');
            }

            const updatedData = await response.json();
            setSystemMessage(updatedData);

            toast.success('Persona AI disimpan');
        } catch (error) {
            console.error('Error updating system message:', error);
            toast.error('Gagal menyimpan Persona AI');
        } finally {
            setSaving(false);
        }
    };

    const handleReset = () => {
        if (systemMessage) {
            setContent(systemMessage.content);
            toast.info('Perubahan dibatalkan');
        }
    };

    const handleTemplateSelect = (templateKey: PersonaPresetKey) => {
        const template = templates[templateKey];
        setContent(template.content);
        toast.success(`Template "${template.name}" diterapkan`);
    };

    if (loading) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Persona AI</CardTitle>
                    <CardDescription>
                        Atur persona & perilaku asisten AI.
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </CardContent>
            </Card>
        );
    }

    const hasChanges = content !== systemMessage?.content;
    // The org's own saved persona; an unsaved default (synthetic id) has no
    // real "last changed" time.
    const saved = !!systemMessage && systemMessage.id !== SYNTHETIC_PERSONA_ID;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Persona AI</CardTitle>
                <CardDescription>
                    Atur persona & perilaku asisten AI. Default-nya dibangun otomatis
                    dari Profil Bisnis; edit di sini untuk override penuh.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        Pilih Template (Opsional)
                    </label>
                    <Select onValueChange={(value) => handleTemplateSelect(value as PersonaPresetKey)}>
                        <SelectTrigger>
                            <SelectValue placeholder="Pilih template untuk mengisi otomatis..." />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(templates).map(([key, template]) => (
                                <SelectItem key={key} value={key}>
                                    <span className="font-medium">{template.name}</span>
                                    <span className="ml-2 text-muted-foreground text-xs">
                                        - {template.description}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-2">
                    <label className="text-sm font-medium">
                        Instruksi untuk asisten
                    </label>
                    <Textarea
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        placeholder="Tulis instruksi untuk asisten…"
                        className="min-h-[200px] font-mono text-sm sm:min-h-[300px] md:min-h-[400px]"
                    />
                    <p className="text-xs text-muted-foreground">
                        Teks ini menentukan cara asisten menyapa dan menjawab pelanggan.
                    </p>
                </div>

                {saved && (
                    <div className="flex items-center justify-between text-xs text-muted-foreground border-t pt-4">
                        <div>
                            <span className="font-medium">Terakhir diubah:</span> {new Date(systemMessage.updated_at).toLocaleString('id-ID')}
                        </div>
                    </div>
                )}

                <div className="flex gap-2 pt-4 border-t">
                    <Button
                        onClick={handleSave}
                        disabled={saving || !hasChanges}
                        className="flex-1"
                    >
                        {saving ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Menyimpan…
                            </>
                        ) : (
                            <>
                                <Save className="mr-2 h-4 w-4" />
                                Simpan
                            </>
                        )}
                    </Button>
                    <Button
                        onClick={handleReset}
                        variant="outline"
                        disabled={!hasChanges}
                    >
                        <RefreshCw className="mr-2 h-4 w-4" />
                        Reset
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}
