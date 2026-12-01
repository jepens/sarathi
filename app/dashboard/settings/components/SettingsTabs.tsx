'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MessageSquare, Settings, Building2, Zap, Tag, Palette, ToggleRight } from "lucide-react";

// The tab values a link can open with ?tab= (settings/page.tsx).
const TAB_VALUES = ["business", "whatsapp", "quick-replies", "labels", "system", "features", "appearance"];

interface SettingsTabsProps {
    /** The tab to open first (?tab=); anything else opens Profil Bisnis. */
    initialTab?: string;
    businessProfileTab: React.ReactNode;
    whatsappTab: React.ReactNode;
    quickRepliesTab: React.ReactNode;
    labelsTab: React.ReactNode;
    featuresTab: React.ReactNode;
    appearanceTab: React.ReactNode;
    systemMessageTab: React.ReactNode;
}

export function SettingsTabs({ initialTab, businessProfileTab, whatsappTab, quickRepliesTab, labelsTab, featuresTab, appearanceTab, systemMessageTab }: SettingsTabsProps) {
    const defaultTab = initialTab && TAB_VALUES.includes(initialTab) ? initialTab : "business";
    return (
        // Keyed by the tab so a link to another ?tab= of this page switches tabs.
        <Tabs key={defaultTab} defaultValue={defaultTab} className="w-full">
            {/* flex + overflow-x-auto so the tabs never overlap: each grows to
                fill on wide screens (flex-1) but never shrinks below its label
                (min-w-max), and the row scrolls horizontally when too narrow
                instead of colliding. */}
            <TabsList className="flex w-full justify-start overflow-x-auto">
                <TabsTrigger value="business" className="flex flex-1 min-w-max items-center gap-2">
                    <Building2 className="w-4 h-4" />
                    <span>Profil Bisnis</span>
                </TabsTrigger>
                <TabsTrigger value="whatsapp" className="flex flex-1 min-w-max items-center gap-2">
                    <MessageSquare className="w-4 h-4" />
                    <span>WhatsApp</span>
                </TabsTrigger>
                <TabsTrigger value="quick-replies" className="flex flex-1 min-w-max items-center gap-2">
                    <Zap className="w-4 h-4" />
                    <span>Balasan Cepat</span>
                </TabsTrigger>
                <TabsTrigger value="labels" className="flex flex-1 min-w-max items-center gap-2">
                    <Tag className="w-4 h-4" />
                    <span>Label</span>
                </TabsTrigger>
                <TabsTrigger value="system" className="flex flex-1 min-w-max items-center gap-2">
                    <Settings className="w-4 h-4" />
                    <span>Persona AI</span>
                </TabsTrigger>
                <TabsTrigger value="features" className="flex flex-1 min-w-max items-center gap-2">
                    <ToggleRight className="w-4 h-4" />
                    <span>Fitur</span>
                </TabsTrigger>
                <TabsTrigger value="appearance" className="flex flex-1 min-w-max items-center gap-2">
                    <Palette className="w-4 h-4" />
                    <span>Tampilan</span>
                </TabsTrigger>
            </TabsList>

            <TabsContent value="business" className="mt-6">
                {businessProfileTab}
            </TabsContent>

            <TabsContent value="whatsapp" className="mt-6">
                {whatsappTab}
            </TabsContent>

            <TabsContent value="quick-replies" className="mt-6">
                {quickRepliesTab}
            </TabsContent>

            <TabsContent value="labels" className="mt-6">
                {labelsTab}
            </TabsContent>

            <TabsContent value="system" className="mt-6">
                {systemMessageTab}
            </TabsContent>

            <TabsContent value="features" className="mt-6">
                {featuresTab}
            </TabsContent>

            <TabsContent value="appearance" className="mt-6">
                {appearanceTab}
            </TabsContent>
        </Tabs>
    );
}
