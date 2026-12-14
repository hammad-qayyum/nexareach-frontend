"use client";

import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  LogInIcon,
  MailIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type Mailbox, type SmtpSecurity, unwrap } from "@/lib/api/client";
import { errorMessage } from "@/lib/errors";
import { startGoogleConnect, useGoogleStatus } from "@/lib/google";
import { canEdit, isAdmin, useCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

const DEFAULT_PORT: Record<SmtpSecurity, number> = { SSL: 465, STARTTLS: 587, NONE: 1025 };
const GOOGLE_SMTP = "smtp.gmail.com";
const GOOGLE_IMAP = "imap.gmail.com";

type Kind = "webmail" | "google";
type GoogleWay = "oauth" | "admin" | "app_password";

export function MailboxDialog({
  state,
  onOpenChange,
  onSaved,
  onChanged,
}: {
  state: { mailbox: Mailbox | null } | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog open={!!state} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {state &&
          (state.mailbox ? (
            <EditMailbox
              key={state.mailbox.id}
              mailbox={state.mailbox}
              onCancel={() => onOpenChange(false)}
              onSaved={onSaved}
              onChanged={onChanged}
            />
          ) : (
            <AddMailbox onCancel={() => onOpenChange(false)} onSaved={onSaved} onChanged={onChanged} />
          ))}
      </DialogContent>
    </Dialog>
  );
}

type Done = { onCancel: () => void; onSaved: () => void; onChanged: () => void };

// --- Adding: first the kind of mailbox, then how to connect it --------------------------------------------

function AddMailbox(done: Done) {
  const [kind, setKind] = useState<Kind | null>(null);
  // Not chosen yet: the screen opens on the first way that's ready (see GoogleWays).
  const [way, setWay] = useState<GoogleWay | null>(null);

  if (kind === null) {
    return (
      <div className="grid gap-6">
        <DialogHeader>
          <DialogTitle>Add a mailbox</DialogTitle>
          <DialogDescription>First, where is this mailbox hosted? That decides how NexaReach connects to it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            icon={<MailIcon />}
            title="Webmail (cPanel)"
            example="e.g. ali@fastnexa.com"
            onClick={() => setKind("webmail")}
          >
            A mailbox on your own web hosting, read at a webmail page such as mail.fastnexa.com or in cPanel. Connects
            with the mailbox&apos;s password.
          </Choice>
          <Choice
            icon={<GoogleMark />}
            title="Google Workspace (G Suite) / Gmail"
            example="e.g. sarah@fastnexa.us"
            onClick={() => setKind("google")}
          >
            A mailbox you read at mail.google.com, on a company domain (Google Workspace, once called G Suite) or a
            gmail.com address.
          </Choice>
        </div>
        <p className="text-xs text-muted-foreground">
          Not sure? Open the mailbox in a browser: if it&apos;s Gmail (mail.google.com), choose Google. Anything else
          (Roundcube, Horde, cPanel webmail) is Webmail.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={done.onCancel}>
            Cancel
          </Button>
        </DialogFooter>
      </div>
    );
  }

  const back = (
    <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setKind(null)}>
      <ArrowLeftIcon data-icon="inline-start" /> Choose another kind
    </Button>
  );
  if (kind === "webmail") return <PasswordForm preset="webmail" back={back} {...done} />;
  return <GoogleWays way={way} setWay={setWay} back={back} {...done} />;
}

function Choice({
  icon,
  title,
  example,
  onClick,
  children,
}: {
  icon: ReactNode;
  title: string;
  example: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group grid gap-2 rounded-xl border p-4 text-left transition-colors hover:border-primary hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span className="flex items-center gap-2 font-medium [&_svg]:size-5">
        {icon}
        {title}
        <ChevronRightIcon className="ml-auto size-4 text-muted-foreground group-hover:text-foreground" />
      </span>
      <span className="text-sm text-muted-foreground">{children}</span>
      <span className="text-xs font-medium text-muted-foreground">{example}</span>
    </button>
  );
}

/** Google's "G", drawn simply (no brand image needed). */
function GoogleMark() {
  return (
    <span aria-hidden className="grid size-5 place-items-center rounded-full border text-[11px] font-bold">
      G
    </span>
  );
}

/** A numbered how-to, always visible next to the form it explains. */
function Steps({ title, items }: { title: string; items: ReactNode[] }) {
  return (
    <section className="grid gap-2 rounded-lg border bg-muted/30 p-4" aria-label={title}>
      <h3 className="text-sm font-medium">{title}</h3>
      <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-muted-foreground marker:text-foreground">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ol>
    </section>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{children}</code>;
}

// --- Google: three ways ---------------------------------------------------------------------------------------

function GoogleWays({
  way,
  setWay,
  back,
  ...done
}: Done & { way: GoogleWay | null; setWay: (w: GoogleWay) => void; back: ReactNode }) {
  const status = useGoogleStatus();
  // Until someone picks, show the easiest way that works now: Connect with Google, else the admin connection
  // (just the address), else an App password.
  const role = useCurrentUser().role;
  const admin = canEdit(role);
  // The admin connection can sign in as any company address, so only admins add mailboxes that way.
  const adminsOnly = !isAdmin(role);
  const adminReady = !!status.data?.admin_ready && !adminsOnly;
  const ready: GoogleWay = status.data?.oauth_ready ? "oauth" : adminReady ? "admin" : "app_password";
  const shown: GoogleWay = way ?? (status.data ? ready : "oauth");
  const oauthNote = status.data
    ? status.data.oauth_ready
      ? null
      : errorMessage(status.data.oauth_problem ?? "google_oauth_not_set_up")
    : null;
  const adminNote = adminsOnly
    ? errorMessage("google_admin_admins_only")
    : status.data && !status.data.admin_ready
      ? errorMessage("google_admin_not_set_up")
      : null;

  return (
    <div className="grid gap-5">
      {back}
      <DialogHeader>
        <DialogTitle>Add a Google Workspace / Gmail mailbox</DialogTitle>
        <DialogDescription>Pick how to connect it. Each way has its own steps below.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How to connect">
        <Way
          selected={shown === "oauth"}
          onSelect={() => setWay("oauth")}
          icon={<LogInIcon />}
          title="Connect with Google"
          badge="Recommended"
          note={oauthNote ? "Not set up yet" : null}
        >
          Sign in at Google and press Allow. No password is kept.
        </Way>
        <Way
          selected={shown === "admin"}
          onSelect={() => setWay("admin")}
          icon={<ShieldCheckIcon />}
          title="Admin connection"
          note={adminsOnly ? "Admins only" : adminNote ? "Not set up yet" : null}
        >
          Just type the address. For mailboxes in your company&apos;s Google Workspace.
        </Way>
        <Way
          selected={shown === "app_password"}
          onSelect={() => setWay("app_password")}
          icon={<KeyRoundIcon />}
          title="App password"
        >
          A 16-letter password made in the Google account. Works without any setup.
        </Way>
      </div>

      {shown === "oauth" && (
        <ConnectWithGoogle
          note={oauthNote}
          loading={!status.data}
          admin={admin}
          onCancel={done.onCancel}
          onUseAdmin={adminReady ? () => setWay("admin") : undefined}
        />
      )}
      {shown === "admin" && (
        <AdminConnection note={adminNote} adminsOnly={adminsOnly} loading={!status.data} admin={admin} {...done} />
      )}
      {shown === "app_password" && <PasswordForm preset="app_password" {...done} />}
    </div>
  );
}

function Way({
  selected,
  onSelect,
  icon,
  title,
  badge,
  note,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  badge?: string;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "grid content-start gap-1.5 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        selected ? "border-primary bg-primary/5" : "hover:bg-accent/40",
      )}
    >
      <span className="flex items-center gap-1.5 font-medium [&_svg]:size-4">
        {selected ? <CheckIcon className="text-primary" /> : icon}
        {title}
      </span>
      {badge && (
        <Badge variant="secondary" className="w-fit">
          {badge}
        </Badge>
      )}
      <span className="text-xs text-muted-foreground">{children}</span>
      {note && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{note}</span>}
    </button>
  );
}

function SetUpFirst({ note, admin }: { note: string; admin: boolean }) {
  return (
    <Alert>
      <AlertDescription className="grid gap-2">
        <span>{note}</span>
        {admin ? (
          <Link href="/settings/google" className="w-fit font-medium underline underline-offset-4">
            Set it up in Settings → Google
          </Link>
        ) : (
          <span>Ask a member or admin to set it up in Settings → Google, or use an App password for now.</span>
        )}
      </AlertDescription>
    </Alert>
  );
}

function ConnectWithGoogle({
  note,
  loading,
  admin,
  onCancel,
  onUseAdmin,
}: {
  note: string | null;
  loading: boolean;
  admin: boolean;
  onCancel: () => void;
  /** Set when the admin connection is ready: the way that needs nothing more. */
  onUseAdmin?: () => void;
}) {
  const go = useMutation({ mutationFn: () => startGoogleConnect() });
  return (
    <div className="grid gap-4">
      <Steps
        title="How Connect with Google works"
        items={[
          <>Press <strong>Connect with Google</strong> below.</>,
          <>
            Google asks you to sign in: choose <strong>the mailbox you&apos;re adding</strong> (e.g. sarah@fastnexa.us), not your
            own account. If you aren&apos;t that person, ask them to do this step, or sign in with their details.
          </>,
          <>
            Google lists what NexaReach may do with the mail (&ldquo;read, compose, send…&rdquo;): make sure that box is{" "}
            <strong>ticked</strong>, then press <strong>Continue</strong> / <strong>Allow</strong>. (If Google first says the app
            isn&apos;t verified, press <strong>Advanced → Continue</strong>.) NexaReach only sends campaign emails, reads replies and files warm-up emails.
          </>,
          <>You come back here: the mailbox is added and tested. Then set its sender name and daily cap with Edit.</>,
          <>
            Changing the Google password doesn&apos;t break it. To cut it off, remove NexaReach at myaccount.google.com →
            Security → Your connections to third-party apps.
          </>,
        ]}
      />
      {note && onUseAdmin && (
        <Alert>
          <AlertDescription className="grid gap-2">
            <span>
              The <strong>Admin connection</strong> is ready and needs no Google sign-in: just type the mailbox&apos;s address.
            </span>
            <Button type="button" size="sm" className="w-fit" onClick={onUseAdmin}>
              <ShieldCheckIcon data-icon="inline-start" /> Use the Admin connection
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {note && <SetUpFirst note={note} admin={admin} />}
      {go.error && (
        <Alert variant="destructive">
          <AlertDescription>{go.error.message}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" disabled={loading || !!note || go.isPending} onClick={() => go.mutate()}>
          <LogInIcon data-icon="inline-start" /> {go.isPending ? "Opening Google…" : "Connect with Google"}
        </Button>
      </DialogFooter>
    </div>
  );
}

function AdminConnection({
  note,
  loading,
  adminsOnly,
  admin,
  onCancel,
  onSaved,
  onChanged,
}: Done & { note: string | null; adminsOnly: boolean; loading: boolean; admin: boolean }) {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const sending = useSendingFields(null);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/mailboxes", {
          body: {
            email,
            display_name: displayName,
            auth_method: "GOOGLE_ADMIN",
            imap_port: 993,
            warmup_enabled: false,
            ...sending.values,
          },
        }),
      ),
    onSuccess: (m) => afterSave(m, onSaved, onChanged),
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Steps
        title="How the admin connection works"
        items={[
          <>
            Once, a Google Workspace admin lets NexaReach use the company&apos;s mailboxes (Settings → Google shows them how).
          </>,
          <>Then an admin adds a mailbox by typing its address and sender name below. No password, no Google sign-in.</>,
          <>Only for addresses in that Google Workspace (e.g. @fastnexa.us), not other companies&apos; or gmail.com.</>,
        ]}
      />
      {note &&
        (adminsOnly ? (
          <Alert>
            <AlertDescription>{note}</AlertDescription>
          </Alert>
        ) : (
          <SetUpFirst note={note} admin={admin} />
        ))}
      <SaveErrors error={save.error?.message} failure={null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <EmailField value={email} onChange={setEmail} placeholder="sarah@fastnexa.us" />
        <NameField value={displayName} onChange={setDisplayName} placeholder="Sarah Malik" />
      </div>
      {sending.fields}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={loading || !!note || save.isPending}>
          {save.isPending ? "Adding and testing…" : "Add and test"}
        </Button>
      </DialogFooter>
    </form>
  );
}

// --- A password: webmail, or Gmail with an App password ---------------------------------------------------

function PasswordForm({
  preset,
  mailbox: initial = null,
  back,
  onCancel,
  onSaved,
  onChanged,
}: Done & { preset: "webmail" | "app_password"; mailbox?: Mailbox | null; back?: ReactNode }) {
  const google = preset === "app_password";
  // After a first save whose connection test failed, the form keeps editing that saved mailbox.
  const [mailbox, setMailbox] = useState<Mailbox | null>(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const [email, setEmail] = useState(mailbox?.email ?? "");
  const [displayName, setDisplayName] = useState(mailbox?.display_name ?? "");
  const [host, setHost] = useState(google ? GOOGLE_SMTP : (mailbox?.smtp_host ?? ""));
  const [security, setSecurity] = useState<SmtpSecurity>(google ? "SSL" : (mailbox?.smtp_security ?? "SSL"));
  const [port, setPort] = useState(String(google ? 465 : (mailbox?.smtp_port ?? 465)));
  const [username, setUsername] = useState(mailbox?.smtp_username ?? "");
  const [password, setPassword] = useState("");
  // Sent copies: cPanel uses the same server for incoming mail, so a new mailbox mirrors the SMTP
  // server until someone types a different one.
  const [imapHost, setImapHost] = useState(google ? GOOGLE_IMAP : mailbox ? (mailbox.imap_host ?? "") : "");
  const [imapTouched, setImapTouched] = useState(google || !!mailbox);
  const [imapPort, setImapPort] = useState(String(mailbox?.imap_port ?? 993));
  const effectiveImapHost = imapTouched ? imapHost : host;
  const sending = useSendingFields(mailbox);
  // A mailbox connected with Google is switched to this password when one is typed.
  const switching = !!mailbox && mailbox.auth_method !== "PASSWORD";

  // Google shows App passwords in groups of 4 letters; the spaces aren't part of it.
  const typed = google ? password.replace(/\s/g, "") : password;

  const save = useMutation({
    mutationFn: async () => {
      const common = {
        display_name: displayName,
        smtp_host: host,
        smtp_port: Number(port),
        smtp_security: security,
        smtp_username: username || email,
        imap_host: effectiveImapHost.trim() || null,
        imap_port: Number(imapPort) || 993,
        ...sending.values,
      };
      if (mailbox) {
        return unwrap(
          api.PATCH("/api/mailboxes/{mailbox_id}", {
            params: { path: { mailbox_id: mailbox.id } },
            body: { ...common, smtp_password: typed || undefined },
          }),
        );
      }
      // Warm-up starts off; it's switched on per mailbox on the Warm-up page.
      return unwrap(
        api.POST("/api/mailboxes", {
          body: {
            ...common,
            email,
            auth_method: "PASSWORD",
            smtp_password: typed,
            warmup_enabled: false,
          },
        }),
      );
    },
    onSuccess: (m) => {
      if (m.connection && !m.connection.ok) {
        // Saved, but not active: stay open so the settings can be corrected and tested again.
        setMailbox(m);
        setFailure(m.connection.detail);
        onChanged();
        return;
      }
      afterSave(m, onSaved, onChanged);
    },
  });

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {back}
      <DialogHeader>
        <DialogTitle>
          {mailbox ? `Edit ${mailbox.email}` : google ? "Add a Google mailbox with an App password" : "Add a webmail (cPanel) mailbox"}
        </DialogTitle>
        <DialogDescription>
          The connection is tested when you save, and the mailbox only becomes active if it works. The password is stored
          encrypted.
        </DialogDescription>
      </DialogHeader>
      {google ? <AppPasswordSteps /> : <WebmailSteps />}
      <FieldGroup>
        <SaveErrors error={save.error?.message} failure={save.isPending ? null : failure} />
        {switching && (
          <Alert>
            <AlertDescription>
              This mailbox signs in with Google now. Typing a password below switches it to that password instead.
            </AlertDescription>
          </Alert>
        )}
        {google && mailbox && !switching && (
          <GoogleSwitch mailbox={mailbox} onSaved={onSaved} onChanged={onChanged} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <EmailField
            value={email}
            onChange={setEmail}
            disabled={!!mailbox}
            placeholder={google ? "sarah@fastnexa.us" : "ali@fastnexa.com"}
          />
          <NameField value={displayName} onChange={setDisplayName} placeholder={google ? "Sarah Malik" : "Ali Khan"} />
        </div>
        {google ? (
          <Field>
            <FieldLabel htmlFor="mb-password">App password</FieldLabel>
            <Input
              id="mb-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              placeholder={mailbox ? "Leave blank to keep" : "abcd efgh ijkl mnop"}
              required={!mailbox || switching}
              className="font-mono"
            />
            <FieldDescription>
              The 16 letters from Google (spaces don&apos;t matter), not the Google account password. Sends through{" "}
              <Code>smtp.gmail.com</Code>, reads replies through <Code>imap.gmail.com</Code>.
            </FieldDescription>
          </Field>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-[1fr_9rem_6rem]">
              <Field>
                <FieldLabel htmlFor="mb-host">Outgoing (SMTP) server</FieldLabel>
                <Input
                  id="mb-host"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="mail.fastnexa.com"
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="mb-security">Security</FieldLabel>
                <Select
                  value={security}
                  onValueChange={(v) => {
                    const next = v as SmtpSecurity;
                    setSecurity(next);
                    setPort(String(DEFAULT_PORT[next]));
                  }}
                >
                  <SelectTrigger id="mb-security" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SSL">SSL (465)</SelectItem>
                    <SelectItem value="STARTTLS">STARTTLS (587)</SelectItem>
                    <SelectItem value="NONE">None (testing)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="mb-port">Port</FieldLabel>
                <Input
                  id="mb-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  required
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="mb-user">Username</FieldLabel>
                <Input
                  id="mb-user"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={email || "Usually the email address"}
                  autoComplete="off"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="mb-password">Password</FieldLabel>
                <Input
                  id="mb-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder={mailbox && !switching ? "Leave blank to keep" : undefined}
                  required={!mailbox || switching}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
              <Field>
                <FieldLabel htmlFor="mb-imap">Incoming (IMAP) server</FieldLabel>
                <Input
                  id="mb-imap"
                  value={effectiveImapHost}
                  onChange={(e) => {
                    setImapTouched(true);
                    setImapHost(e.target.value);
                  }}
                  placeholder="mail.fastnexa.com"
                />
                <FieldDescription>
                  Used to save a copy of every sent email in the Sent folder, and to notice replies (which stop
                  follow-ups). SSL, same username and password. Leave empty to skip both.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="mb-imap-port">Port</FieldLabel>
                <Input
                  id="mb-imap-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={imapPort}
                  onChange={(e) => setImapPort(e.target.value)}
                />
              </Field>
            </div>
          </>
        )}
        {sending.fields}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving and testing…" : mailbox ? "Save and test" : "Add and test"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function WebmailSteps() {
  return (
    <Steps
      title="Where to find these settings (cPanel)"
      items={[
        <>Log in to cPanel and open <strong>Email Accounts</strong>. Find the address (or create it there first).</>,
        <>
          Press <strong>Connect Devices</strong> next to it and look at <strong>Secure SSL/TLS Settings</strong>.
        </>,
        <>
          <strong>Outgoing server</strong>: e.g. <Code>mail.fastnexa.com</Code>, port <Code>465</Code> (SSL).{" "}
          <strong>Incoming server</strong>: usually the same name, IMAP port <Code>993</Code>.
        </>,
        <>Username is the full email address; the password is the mailbox&apos;s own password.</>,
        <>Save: NexaReach signs in to test it. A wrong password or port shows here so you can fix it.</>,
      ]}
    />
  );
}

/** A link that opens in a new tab, so the Add mailbox form stays open here. */
function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-4"
    >
      {children}
      <ExternalLinkIcon className="size-3" aria-hidden />
    </a>
  );
}

function AppPasswordSteps() {
  return (
    <section className="grid gap-3 rounded-lg border bg-muted/30 p-4" aria-label="Make an App password">
      <h3 className="text-sm font-medium">Make an App password (about 3 minutes)</h3>
      <p className="text-sm text-muted-foreground">
        Do this in your browser <strong className="text-foreground">signed in as the mailbox you&apos;re adding</strong> (e.g.
        sarah@fastnexa.us): check the account picture at the top right of Google&apos;s pages. The links open in a new tab.
      </p>
      <ol className="grid list-decimal gap-2 pl-5 text-sm text-muted-foreground marker:text-foreground">
        <li>
          <strong className="text-foreground">Turn on 2-Step Verification:</strong>{" "}
          <Ext href="https://myaccount.google.com/signinoptions/twosv">open 2-Step Verification</Ext>, press{" "}
          <strong>Get started</strong>, add a phone number for the codes (yours is fine for a shared mailbox) and finish until
          it says &ldquo;2-Step Verification is on&rdquo;. App passwords only appear after this.
        </li>
        <li>
          <strong className="text-foreground">Make the App password:</strong>{" "}
          <Ext href="https://myaccount.google.com/apppasswords">open App passwords</Ext>, type the name <Code>NexaReach</Code>{" "}
          and press <strong>Create</strong>.
        </li>
        <li>
          <strong className="text-foreground">Copy it:</strong> Google shows 16 letters in a yellow box (e.g.{" "}
          <Code>abcd efgh ijkl mnop</Code>), <strong>only once</strong>. Paste them into the App password box below.
        </li>
        <li>
          <strong className="text-foreground">Turn on IMAP</strong> so NexaReach can read replies:{" "}
          <Ext href="https://mail.google.com/mail/u/0/#settings/fwdandpop">open Gmail&apos;s Forwarding and POP/IMAP settings</Ext>
          , choose <strong>Enable IMAP</strong> and press <strong>Save Changes</strong> at the bottom.
        </li>
        <li>
          Press <strong>Add and test</strong> below. &ldquo;Connected… Sent copies go to…&rdquo; means it works.
        </li>
      </ol>
      <div className="grid gap-1.5 border-t pt-3 text-xs text-muted-foreground">
        <p>
          <strong className="text-foreground">Not a passkey:</strong> &ldquo;Create a passkey&rdquo; on Google&apos;s Security page
          is for people signing in with a fingerprint or face, and NexaReach can&apos;t use it. If you made one by mistake, remove
          it (✕) so others using that computer can&apos;t open the mailbox.
        </p>
        <p>
          <strong className="text-foreground">&ldquo;The setting you are looking for is not available&rdquo;</strong> on the App
          passwords page: 2-Step Verification isn&apos;t fully on yet, or the Google Workspace admin blocks it (they allow it at{" "}
          <Ext href="https://admin.google.com/ac/security/2sv">admin.google.com → Security → 2-Step Verification</Ext>). Or use the{" "}
          <strong>Admin connection</strong> instead, which needs no App password.
        </p>
        <p>
          <strong className="text-foreground">IMAP greyed out:</strong> the admin allows it at admin.google.com → Apps → Google
          Workspace → Gmail → End User Access → POP and IMAP access.
        </p>
        <p>
          <strong className="text-foreground">Wrong mailbox opened?</strong> Gmail&apos;s link opens the first account signed in
          to this browser; switch accounts with the picture at the top right.
        </p>
        <p>Changing the Google password cancels App passwords: make a new one and paste it here with Edit.</p>
      </div>
    </section>
  );
}

// --- Editing ---------------------------------------------------------------------------------------------

function EditMailbox({ mailbox, ...done }: Done & { mailbox: Mailbox }) {
  const [usePassword, setUsePassword] = useState(false);
  if (mailbox.auth_method === "PASSWORD" || usePassword) {
    const preset = mailbox.smtp_host.toLowerCase() === GOOGLE_SMTP || usePassword ? "app_password" : "webmail";
    return <PasswordForm preset={preset} mailbox={mailbox} {...done} />;
  }
  return <GoogleEdit mailbox={mailbox} onUsePassword={() => setUsePassword(true)} {...done} />;
}

function GoogleEdit({ mailbox, onUsePassword, onCancel, onSaved, onChanged }: Done & { mailbox: Mailbox; onUsePassword: () => void }) {
  const [displayName, setDisplayName] = useState(mailbox.display_name);
  const sending = useSendingFields(mailbox);
  const oauth = mailbox.auth_method === "GOOGLE_OAUTH";
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PATCH("/api/mailboxes/{mailbox_id}", {
          params: { path: { mailbox_id: mailbox.id } },
          body: { display_name: displayName, ...sending.values },
        }),
      ),
    onSuccess: (m) => afterSave(m, onSaved, onChanged),
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>Edit {mailbox.email}</DialogTitle>
        <DialogDescription>
          {oauth
            ? `Connected with Google${mailbox.oauth_account ? ` as ${mailbox.oauth_account}` : ""}: no password is kept.`
            : "Connected through the Google Workspace admin connection: no password is kept."}
        </DialogDescription>
      </DialogHeader>
      <SaveErrors error={save.error?.message} failure={mailbox.status === "ERROR" ? mailbox.last_error : null} />
      <GoogleSwitch mailbox={mailbox} onSaved={onSaved} onChanged={onChanged}>
        <Button type="button" variant="ghost" size="sm" onClick={onUsePassword}>
          <KeyRoundIcon data-icon="inline-start" /> Use an App password instead
        </Button>
      </GoogleSwitch>
      <FieldGroup>
        <NameField value={displayName} onChange={setDisplayName} placeholder="Sarah Malik" />
        {sending.fields}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Sign in to an existing Google mailbox another way: Connect with Google (or reconnect) / the admin connection. */
function GoogleSwitch({
  mailbox,
  onSaved,
  onChanged,
  children,
}: {
  mailbox: Mailbox;
  onSaved: () => void;
  onChanged: () => void;
  children?: ReactNode;
}) {
  const status = useGoogleStatus();
  const role = useCurrentUser().role;
  const admin = canEdit(role);
  const connect = useMutation({ mutationFn: () => startGoogleConnect(mailbox.id) });
  const useAdmin = useMutation({
    mutationFn: () =>
      unwrap(
        api.PATCH("/api/mailboxes/{mailbox_id}", {
          params: { path: { mailbox_id: mailbox.id } },
          body: { auth_method: "GOOGLE_ADMIN" },
        }),
      ),
    onSuccess: (m) => afterSave(m, onSaved, onChanged),
  });
  const oauth = mailbox.auth_method === "GOOGLE_OAUTH";
  const notes = [
    status.data && !status.data.oauth_ready
      ? `Connect with Google: ${errorMessage(status.data.oauth_problem ?? "google_oauth_not_set_up")}`
      : null,
    status.data && !status.data.admin_ready && mailbox.auth_method !== "GOOGLE_ADMIN" && isAdmin(role)
      ? `Admin connection: ${errorMessage("google_admin_not_set_up")}`
      : null,
  ].filter(Boolean);
  const error = connect.error?.message ?? useAdmin.error?.message;
  return (
    <section className="grid gap-2 rounded-lg border p-3" aria-label="Sign-in method">
      <p className="text-sm font-medium">
        {mailbox.auth_method === "PASSWORD" ? "Sign in without a password instead" : "Sign-in"}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!status.data?.oauth_ready || connect.isPending}
          onClick={() => connect.mutate()}
        >
          <LogInIcon data-icon="inline-start" />{" "}
          {connect.isPending ? "Opening Google…" : oauth ? "Reconnect with Google" : "Connect with Google"}
        </Button>
        {mailbox.auth_method !== "GOOGLE_ADMIN" && isAdmin(role) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!status.data?.admin_ready || useAdmin.isPending}
            onClick={() => useAdmin.mutate()}
          >
            <ShieldCheckIcon data-icon="inline-start" /> {useAdmin.isPending ? "Switching and testing…" : "Use the admin connection"}
          </Button>
        )}
        {children}
      </div>
      {notes.map((note) => (
        <p key={note} className="text-xs text-muted-foreground">
          {note}
        </p>
      ))}
      {notes.length > 0 && admin && (
        <Link href="/settings/google" className="w-fit text-xs font-medium underline underline-offset-4">
          Set it up in Settings → Google
        </Link>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </section>
  );
}

// --- Shared pieces ----------------------------------------------------------------------------------------

function afterSave(m: Mailbox, onSaved: () => void, onChanged: () => void) {
  if (m.connection && !m.connection.ok) {
    toast.error(`Saved ${m.email}, but the connection test failed: ${m.connection.detail}`);
    onChanged();
    onSaved();
    return;
  }
  if (m.connection?.ok) toast.success(`Connected. ${m.email} is active. ${m.connection.detail}`);
  else toast.success(`Saved ${m.email}.`);
  onSaved();
}

function SaveErrors({ error, failure }: { error?: string | null; failure: string | null }) {
  return (
    <>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {failure && (
        <Alert variant="destructive">
          <AlertDescription>
            Saved, but not active: the connection test failed. {failure} Correct the settings and save again to re-test.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

function EmailField({
  value,
  onChange,
  disabled = false,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="mb-email">Email address</FieldLabel>
      <Input
        id="mb-email"
        type="email"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        required
        autoFocus={!disabled}
      />
    </Field>
  );
}

function NameField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <Field>
      <FieldLabel htmlFor="mb-name">Sender name</FieldLabel>
      <Input
        id="mb-name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        required
      />
    </Field>
  );
}

/** Signature, daily cap and ramp-up: the same for every kind of mailbox. */
function useSendingFields(mailbox: Mailbox | null) {
  const [signature, setSignature] = useState(mailbox?.signature ?? "");
  const [cap, setCap] = useState(String(mailbox?.daily_cap ?? 40));
  // Ramp-up: on for a new mailbox; off means it uses its full daily cap from day one.
  const [rampUp, setRampUp] = useState(mailbox?.ramp_up_enabled ?? true);
  const [rampStart, setRampStart] = useState(String(mailbox?.ramp_start_limit ?? 5));
  const values = {
    signature,
    daily_cap: Number(cap),
    ramp_up_enabled: rampUp,
    ramp_start_limit: Math.max(1, Number(rampStart) || 5),
  };
  const fields = (
    <>
      <Field>
        <FieldLabel htmlFor="mb-signature">Signature</FieldLabel>
        <Textarea
          id="mb-signature"
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          placeholder={"Sarah Malik\nBusiness Development, FastNexa\nfastnexa.com"}
          maxLength={1000}
          rows={3}
        />
        <FieldDescription>
          Added at the end of every campaign email and follow-up from this mailbox, above the opt-out line. Plain text;
          keep it to a few lines. Leave empty for none.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="mb-cap">Daily cap</FieldLabel>
        <Input
          id="mb-cap"
          type="number"
          min={1}
          max={500}
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          className="w-28"
          required
        />
        <FieldDescription>
          The most emails this mailbox sends per day across all campaigns and warm-up. 40 is the safe limit for a mailbox
          that hasn&apos;t been warmed up.
        </FieldDescription>
      </Field>
      <Field>
        <Label className="flex items-start gap-2 font-normal">
          <Checkbox className="mt-0.5" checked={rampUp} onCheckedChange={(on) => setRampUp(on === true)} />
          <span className="grid gap-0.5">
            <span className="font-medium">Start slowly (ramp-up)</span>
            <span className="text-xs text-muted-foreground">
              For a new mailbox: it starts with a few emails a day and adds 3 every 2 working days until it reaches the
              daily cap (about 4 weeks from 5). Turn off for a mailbox that has been sending for a while.
              {mailbox?.ramp_up_enabled && !rampUp ? " Turning it off uses the full cap from today." : ""}
              {mailbox && !mailbox.ramp_up_enabled && rampUp ? " Turning it on starts again from today." : ""}
            </span>
          </span>
        </Label>
        {rampUp && (
          <div className="flex items-center gap-2 pl-6 text-sm">
            <span>Start at</span>
            <Input
              id="mb-ramp-start"
              aria-label="Emails a day at the start"
              type="number"
              min={1}
              max={500}
              value={rampStart}
              onChange={(e) => setRampStart(e.target.value)}
              className="h-8 w-20"
            />
            <span className="text-muted-foreground">
              a day{mailbox?.ramp_day ? ` · today is day ${mailbox.ramp_day}, limit ${mailbox.daily_limit_today}` : ""}
            </span>
          </div>
        )}
      </Field>
    </>
  );
  return { values, fields };
}
