import { ContactList } from './components/ContactList';

export default function ContactsPage() {
    return (
        <div className="h-full">
            <div className="mb-6">
                <h1 className="text-2xl font-bold tracking-tight">Kontak</h1>
                <p className="text-muted-foreground">
                    Nomor yang pernah chat dengan bisnis Anda atau yang Anda tambahkan.
                </p>
            </div>
            <div className="h-[calc(100dvh-13rem)] md:h-[calc(100dvh-12rem)]">
                <ContactList />
            </div>
        </div>
    );
}
