import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Award, Download, ExternalLink, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { downloadCertificate, downloadCertificatesPdf, renderCertificate, verifyUrl, type CertificateData, type CertificateSignature } from "@/lib/certificate";
import { Link } from "react-router-dom";

const call = async (password: string, body: Record<string, unknown>) => {
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-api`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-admin-password": password, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` }, body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Request failed. Please retry.");
  return json;
};
type Event = { id: string; title: string };
type Registration = { id: string; full_name: string; email: string; payment_status: string };
type Certificate = CertificateData & { id: string };
const emptySignature = (): CertificateSignature => ({ name: "", designation: "", image_url: "" });

export const CertificatesPanel = ({ password }: { password: string }) => {
  const queryClient = useQueryClient();
  const [eventId, setEventId] = useState("");
  const [page, setPage] = useState(0);
  const [certificatePage, setCertificatePage] = useState(0);
  const [achievement, setAchievement] = useState("Participation");
  const [issuedOn, setIssuedOn] = useState(new Date().toLocaleDateString("en-CA"));
  const [authority, setAuthority] = useState("The AI Wings, Gyan Ganga College of Technology");
  const [draftSignatures, setDraftSignatures] = useState<CertificateSignature[] | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [preview, setPreview] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const events = useQuery({ queryKey: ["certificate-events"], queryFn: async () => (await call(password, { action: "list", table: "events" })).data as Event[] });
  const settings = useQuery({ queryKey: ["certificate-settings"], queryFn: async () => (await call(password, { action: "certificate-settings" })).data as { signatures: CertificateSignature[] } });
  const signatures = draftSignatures ?? settings.data?.signatures ?? [emptySignature(), emptySignature()];
  const roster = useQuery({ queryKey: ["certificate-roster", eventId, page], enabled: !!eventId, queryFn: () => call(password, { action: "certificate-roster", event_id: eventId, page }) });
  const certificates = useQuery({ queryKey: ["certificates", eventId, certificatePage], queryFn: () => call(password, { action: "certificate-list", ...(eventId ? { event_id: eventId } : {}), page: certificatePage }) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["certificates"] });
  const issue = useMutation({
    mutationFn: (registrationId?: string) => call(password, { action: "certificate-issue", event_id: eventId, ...(registrationId ? { registration_ids: [registrationId] } : {}), achievement_type: achievement, issued_on: issuedOn, issued_by: authority }),
    onSuccess: data => { toast.success(`${data.processed} registration(s) processed. Existing certificates kept unchanged.`); setCertificatePage(0); refresh(); },
    onError: (error: Error) => { toast.error(error.message); refresh(); },
  });
  const saveSettings = useMutation({ mutationFn: () => call(password, { action: "certificate-settings", payload: { signatures } }), onSuccess: data => { queryClient.setQueryData(["certificate-settings"], data.data); setDraftSignatures(null); toast.success("Signatures saved"); }, onError: (e: Error) => toast.error(e.message) });
  const revoke = useMutation({ mutationFn: (id: string) => call(password, { action: "certificate-revoke", id }), onSuccess: () => { refresh(); toast.success("Certificate revoked"); }, onError: (e: Error) => toast.error(e.message) });
  const updateSignature = (index: number, field: keyof CertificateSignature, value: string) => {
    const next = [signatures[0] ?? emptySignature(), signatures[1] ?? emptySignature()];
    next[index] = { ...next[index], [field]: value };
    setDraftSignatures(next);
  };
  const upload = async (index: number, file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) { toast.error("Use PNG, JPEG or WebP under 2 MB"); return; }
    setUploading(index);
    try {
      const content = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = reject; reader.readAsDataURL(file); });
      const result = await call(password, { action: "certificate-upload", content, mime: file.type });
      updateSignature(index, "image_url", result.url);
      toast.success("Signature uploaded. Save signatures to apply.");
    } catch (e) { toast.error((e as Error).message); }
    finally { setUploading(null); }
  };
  const showPreview = async (certificate: Certificate) => {
    setPreviewBusy(true);
    try { setPreview(await renderCertificate({ ...certificate, signatures: settings.data?.signatures ?? [] })); }
    catch (e) { toast.error((e as Error).message); }
    finally { setPreviewBusy(false); }
  };
  const download = async (certificate: Certificate, format: "png" | "pdf") => {
    setDownloading(true);
    try { await downloadCertificate({ ...certificate, signatures: settings.data?.signatures ?? [] }, format); }
    catch (e) { toast.error((e as Error).message); }
    finally { setDownloading(false); }
  };
  const batchPdf = async () => {
    setDownloading(true);
    try {
      const rows: CertificateData[] = [];
      // Advance by actual results so a lower Data API cap cannot skip certificates.
      let offset = 0;
      while (true) {
        const result = await call(password, { action: "certificate-export", event_id: eventId, offset });
        if (!result.data.length) break;
        rows.push(...result.data.map((row: CertificateData) => ({ ...row, signatures: settings.data?.signatures ?? [] })));
        offset += result.data.length;
      }
      if (!rows.length) { toast.error("Issue certificates first"); return; }
      await downloadCertificatesPdf(rows);
    } catch (e) { toast.error((e as Error).message); }
    finally { setDownloading(false); }
  };
  const error = events.error || settings.error || roster.error || certificates.error;
  return <div className="space-y-6">
    <div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-display text-2xl font-bold flex items-center gap-2"><Award className="text-primary" /> Certificates</h2><p className="text-sm text-muted-foreground">Issue official certificates. Downloads are admin-only; anyone with an ID can verify.</p></div><Button variant="outline" asChild><Link to="/verify">Open verification <ExternalLink className="ml-2 h-4 w-4" /></Link></Button></div>
    {error && <div role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm">Could not load certificate data. Please retry when Lovable Cloud is available.<Button variant="outline" className="ml-3" onClick={() => { events.refetch(); settings.refetch(); if (eventId) roster.refetch(); certificates.refetch(); }}>Retry</Button></div>}
    <section className="rounded-2xl border border-border bg-gradient-card p-5 space-y-4">
      <h3 className="font-semibold">Issue certificates</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div><Label>Event</Label><Select value={eventId} onValueChange={id => { setEventId(id); setPage(0); setCertificatePage(0); }}><SelectTrigger aria-label="Event"><SelectValue placeholder="Select an event" /></SelectTrigger><SelectContent>{events.data?.map(event => <SelectItem key={event.id} value={event.id}>{event.title}</SelectItem>)}</SelectContent></Select></div>
        <div><Label>Achievement</Label><Select value={achievement} onValueChange={setAchievement}><SelectTrigger aria-label="Achievement"><SelectValue /></SelectTrigger><SelectContent>{["Participation", "Winner", "Excellence"].map(type => <SelectItem key={type} value={type}>{type}</SelectItem>)}</SelectContent></Select></div>
        <div><Label htmlFor="certificate-date">Issue date</Label><Input id="certificate-date" type="date" value={issuedOn} onChange={e => setIssuedOn(e.target.value)} /></div>
        <div><Label htmlFor="certificate-authority">Issuing authority</Label><Input id="certificate-authority" maxLength={150} value={authority} onChange={e => setAuthority(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap gap-3"><Button disabled={!eventId || issue.isPending || !issuedOn || !authority.trim() || !!error} onClick={() => { if (confirm("Issue certificates to every registered student in this event? Existing certificates will not change.")) issue.mutate(undefined); }}>{issue.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Generate whole batch</Button><Button variant="outline" disabled={!eventId || downloading || !!error} onClick={batchPdf}><Download className="h-4 w-4 mr-2" />Download event PDF</Button></div>
      <p className="text-xs text-muted-foreground">One certificate per registration. Confirm attendance yourself before issuing. To change an issued certificate, revoke it and issue it again.</p>
      {roster.isFetching && <Loader2 className="h-5 w-5 animate-spin" />}
      {eventId && !roster.isFetching && <div className="space-y-2">{(roster.data?.data ?? []).map((row: Registration) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"><div><p className="font-medium">{row.full_name}</p><p className="text-xs text-muted-foreground">{row.email} · Payment: {row.payment_status}</p></div><Button variant="outline" size="sm" disabled={issue.isPending || !issuedOn || !authority.trim()} onClick={() => issue.mutate(row.id)}>Generate certificate</Button></div>)}{roster.data?.count === 0 && <p className="text-muted-foreground text-sm">No registrations for this event.</p>}<div className="flex items-center gap-3"><Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous students</Button><span className="text-xs">Page {page + 1} · {roster.data?.count ?? 0} students</span><Button size="sm" variant="outline" disabled={(page + 1) * 25 >= (roster.data?.count ?? 0)} onClick={() => setPage(p => p + 1)}>Next students</Button></div></div>}
    </section>
    <section className="rounded-2xl border border-border bg-gradient-card p-5 space-y-4"><h3 className="font-semibold">Custom signatures</h3><p className="text-xs text-muted-foreground">Saved signatures are used for previews and future downloads. Transparent PNG works best.</p><div className="grid sm:grid-cols-2 gap-5">{[0, 1].map(index => <div key={index} className="space-y-3 rounded-xl border border-border p-4"><p className="text-sm font-medium">Signatory {index + 1}</p><Input aria-label={`Signatory ${index + 1} name`} placeholder="Name" maxLength={100} value={signatures[index]?.name ?? ""} onChange={e => updateSignature(index, "name", e.target.value)} /><Input aria-label={`Signatory ${index + 1} designation`} placeholder="Designation" maxLength={100} value={signatures[index]?.designation ?? ""} onChange={e => updateSignature(index, "designation", e.target.value)} />{signatures[index]?.image_url && <div className="flex items-center gap-3"><img src={signatures[index].image_url} alt={`Signatory ${index + 1} signature`} className="h-16 w-36 object-contain bg-white rounded" /><Button variant="ghost" size="icon" aria-label={`Remove signature ${index + 1}`} onClick={() => updateSignature(index, "image_url", "")}><X className="h-4 w-4" /></Button></div>}<Label className="inline-flex cursor-pointer items-center gap-2 text-primary"><Upload className="h-4 w-4" />{uploading === index ? "Uploading…" : "Upload signature"}<input type="file" className="sr-only" aria-label={`Upload signature ${index + 1}`} accept="image/png,image/jpeg,image/webp" disabled={uploading !== null} onChange={e => { upload(index, e.target.files?.[0]); e.target.value = ""; }} /></Label></div>)}</div><Button variant="outline" disabled={saveSettings.isPending || uploading !== null || settings.isLoading || !!settings.error} onClick={() => saveSettings.mutate()}>Save signatures</Button></section>
    <section className="rounded-2xl border border-border bg-gradient-card p-5 space-y-4"><h3 className="font-semibold">Issued certificates · {certificates.data?.count ?? 0}</h3>{certificates.isFetching && <Loader2 className="h-5 w-5 animate-spin" />}{(certificates.data?.data ?? []).map((row: Certificate) => <div key={row.id} className="rounded-xl border border-border p-4 flex flex-wrap justify-between gap-4"><div className="min-w-0"><p className="font-semibold">{row.full_name}</p><p className="text-sm text-muted-foreground">{row.event_title} · {row.achievement_type}</p><p className="text-xs font-mono text-primary break-all mt-1">{row.certificate_id}</p></div><div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" disabled={previewBusy || !!settings.error} onClick={() => showPreview(row)}>Preview</Button><Button size="sm" variant="outline" disabled={downloading || !!settings.error} onClick={() => download(row, "png")}>PNG</Button><Button size="sm" variant="outline" disabled={downloading || !!settings.error} onClick={() => download(row, "pdf")}>PDF</Button><Button size="sm" variant="ghost" asChild><Link to={`/verify/${encodeURIComponent(row.certificate_id)}`}>Verify</Link></Button><Button size="sm" variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(verifyUrl(row.certificate_id)); toast.success("Verification link copied"); } catch { toast.error("Could not copy link"); } }}>Copy link</Button><Button size="sm" variant="ghost" className="text-destructive" disabled={revoke.isPending} onClick={() => { if (confirm("Revoke this certificate? Its ID will no longer verify.")) revoke.mutate(row.id); }}>Revoke</Button></div></div>)}{certificates.data?.count === 0 && <p className="text-sm text-muted-foreground">No certificates issued yet.</p>}<div className="flex gap-3 items-center"><Button size="sm" variant="outline" disabled={certificatePage === 0} onClick={() => setCertificatePage(p => p - 1)}>Previous certificates</Button><span className="text-xs">Page {certificatePage + 1}</span><Button size="sm" variant="outline" disabled={(certificatePage + 1) * 25 >= (certificates.data?.count ?? 0)} onClick={() => setCertificatePage(p => p + 1)}>Next certificates</Button></div></section>
    <Dialog open={!!preview} onOpenChange={open => { if (!open) setPreview(""); }}><DialogContent className="max-w-5xl"><DialogHeader><DialogTitle>Certificate preview</DialogTitle></DialogHeader>{preview && <img src={preview} alt="Official certificate preview" className="w-full" />}</DialogContent></Dialog>
  </div>;
};