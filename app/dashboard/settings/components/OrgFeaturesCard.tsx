import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { OrgFeatureKey } from '@/lib/settings/org-features';
import { orgFeatureRows } from './org-feature-rows';

// The org's optional features (org_features, D40) are switched on and off by
// the Sarathi team (scripts/org-features.mjs). This card is read-only and only
// says whether each one is on: it gets the booleans, never a config value.
export function OrgFeaturesCard({ enabled }: { enabled: Record<OrgFeatureKey, boolean> }) {
    return (
        <Card>
            <CardHeader>
                <CardTitle>Diatur oleh tim Sarathi</CardTitle>
                <CardDescription>
                    Fitur di bawah dinyalakan dan dimatikan oleh tim Sarathi. Hubungi tim
                    Sarathi untuk menyalakan atau mematikan fitur.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <ul className="divide-y">
                    {orgFeatureRows(enabled).map((row) => (
                        <li key={row.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                            <div className="min-w-0 space-y-1">
                                <p className="text-sm font-medium">{row.name}</p>
                                <p className="text-sm text-muted-foreground">{row.description}</p>
                            </div>
                            {row.active ? (
                                <Badge className="bg-green-500/15 text-green-800 dark:text-green-400 border-green-500/20">
                                    <CheckCircle2 className="w-3 h-3 mr-1" /> {row.status}
                                </Badge>
                            ) : (
                                <Badge variant="secondary">
                                    <XCircle className="w-3 h-3 mr-1" /> {row.status}
                                </Badge>
                            )}
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
}
