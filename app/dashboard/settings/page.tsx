import { SettingsTabs } from "./components/SettingsTabs";
import { SystemMessageEditor } from "./components/SystemMessageEditor";
import { TestChatPreview } from "./components/TestChatPreview";
import { KnowledgeCoverageSummary } from "./components/KnowledgeCoverageSummary";
import { BusinessProfileEditor } from "./components/BusinessProfileEditor";
import { GENERIC_BUSINESS_PROFILE, getBusinessProfile } from "@/lib/settings/business-profile";
import { requireOrgContext } from "@/lib/settings/org-context";
import { getOrgFeatures, type OrgFeatureKey } from "@/lib/settings/org-features";
import { FEATURE_KEYS } from "@/lib/settings/org-features-config.mjs";
import { orgWhatsAppConnected } from "@/lib/whatsapp/credentials";
import { WhatsAppCredentials } from "./components/WhatsAppCredentials";
import { OrgFeaturesCard } from "./components/OrgFeaturesCard";
import { QuickRepliesEditor } from "./components/QuickRepliesEditor";
import { LabelsEditor } from "./components/LabelsEditor";
import { ThemeSettings } from "./components/ThemeSettings";

export default async function SettingsPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string | string[] }>;
}) {
    // ?tab=<value> opens that tab (links from the checklist and the banners);
    // SettingsTabs falls back to Profil Bisnis for anything else.
    const { tab } = await searchParams;

    // Same cached org context the dashboard layout resolved (one lookup per
    // render). Non-members still see the page, with generic defaults.
    const access = await requireOrgContext();
    const orgId = access.ok ? access.orgId : null;

    // The org's optional features (D40), all OFF for a non-member. Only the
    // on/off of each reaches the page's components, never its config.
    const features = orgId ? await getOrgFeatures(orgId) : null;
    const featuresOn = Object.fromEntries(
        FEATURE_KEYS.map((key) => [key, features?.[key].enabled ?? false]),
    ) as Record<OrgFeatureKey, boolean>;
    // The meeting parts of the persona and the test chat follow the org's
    // meetings feature.
    const meetings = featuresOn.meetings;

    const businessProfile = access.ok
        ? await getBusinessProfile(access.supabase, access.orgId)
        : { ...GENERIC_BUSINESS_PROFILE };
    // Every org's WhatsApp number is set up by the Sarathi team (Vault, 2.2d):
    // the page shows only whether it is active, never a URL or a token.
    const waConnected = orgId ? await orgWhatsAppConnected(orgId) : false;

    return (
        <div className="space-y-4 sm:space-y-6">
            <div>
                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Pengaturan</h2>
                <p className="text-muted-foreground">Atur profil bisnis, WhatsApp, dan asisten AI Anda.</p>
            </div>

            {/* Knowledge Coverage Summary */}
            <KnowledgeCoverageSummary />

            <SettingsTabs
                initialTab={typeof tab === 'string' ? tab : undefined}
                businessProfileTab={<BusinessProfileEditor initial={businessProfile} />}
                whatsappTab={
                    <WhatsAppCredentials connected={waConnected} />
                }
                quickRepliesTab={<QuickRepliesEditor />}
                labelsTab={<LabelsEditor />}
                featuresTab={<OrgFeaturesCard enabled={featuresOn} />}
                appearanceTab={<ThemeSettings />}
                systemMessageTab={<SystemMessageEditor profile={businessProfile} meetings={meetings} />}
            />

            {/* Test Chat Preview */}
            <TestChatPreview meetings={meetings} />
        </div>
    );
}
