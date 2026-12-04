"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, CheckCircle2Icon, CircleDashedIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/copy-button";
import { Forbidden } from "@/components/forbidden";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, type Schemas, unwrap } from "@/lib/api/client";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { GOOGLE_STATUS_KEY } from "@/lib/google";
import { canEdit, useCurrentUser } from "@/lib/session";

type Settings = Schemas["GoogleSettingsOut"];
const SETTINGS_KEY = ["google", "settings"] as const;

/** Settings → Google (admins and members; not viewers): set up the two password-free ways to add Google mailboxes. */
export function GoogleView() {
  const me = useCurrentUser();
  if (!canEdit(me.role)) return <Forbidden />;
  return <GoogleSettings />;
}

function GoogleSettings() {
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => unwrap(api.GET("/api/google/settings")) });
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button variant="ghost" size="sm" className="w-fit" asChild>
          <Link href="/settings">
            <ArrowLeftIcon /> Settings
          </Link>
        </Button>
        <PageHeader
          title="Google"
          description="Let people add Google Workspace (G Suite) and Gmail mailboxes without a password. Set up one or both ways; App passwords always work without this."
        />
      </div>
      {settings.error ? (
        <QueryError error={settings.error} onRetry={() => settings.refetch()} />
      ) : settings.isPending ? (
        <Skeleton className="h-96 max-w-3xl" />
      ) : (
        <>
          <OAuthCard key={`oauth-${JSON.stringify(settings.data)}`} settings={settings.data} />
          <AdminCard key={`admin-${settings.data.service_account_client_id}`} settings={settings.data} />
        </>
      )}
    </div>
  );
}

function useSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["GoogleSettingsIn"]) => unwrap(api.PUT("/api/google/settings", { body })),
    onSuccess: (data) => {
      queryClient.setQueryData(SETTINGS_KEY, data);
      queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY });
      toast.success("Google settings saved.");
    },
  });
}

function Ready({ ready, children }: { ready: boolean; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      {ready ? (
        <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" />
      ) : (
        <CircleDashedIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <span>{children}</span>
    </p>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="grid list-decimal gap-2 pl-5 text-sm text-muted-foreground marker:text-foreground">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ol>
  );
}

function Copyable({ value }: { value: string }) {
  return (
    <span className="mt-1 flex items-center gap-1">
      <code className="min-w-0 break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{value}</code>
      <CopyButton value={value} />
    </span>
  );
}

// --- Connect with Google ------------------------------------------------------------------------------

function OAuthCard({ settings: s }: { settings: Settings }) {
  const [clientId, setClientId] = useState(s.client_id);
  const [secret, setSecret] = useState("");
  const save = useSave();
  const needsAddress =
    s.oauth_problem === "google_oauth_needs_https" ||
    s.oauth_problem === "google_oauth_needs_domain" ||
    s.oauth_problem === "google_oauth_localhost";
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Connect with Google</CardTitle>
        <CardDescription>
          People press &ldquo;Connect with Google&rdquo;, sign in as the mailbox and press Allow. Best for most mailboxes.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <Ready ready={s.oauth_ready}>
          {s.oauth_ready ? "Ready: people can use Connect with Google." : errorMessage(s.oauth_problem ?? "google_oauth_not_set_up")}
        </Ready>
        {needsAddress && (
          <Alert>
            <TriangleAlertIcon />
            <AlertDescription>
              Google only sends people back to a web address with a name and https, like{" "}
              <code className="font-mono text-xs">https://outreach.fastnexa.com</code>. Point a DNS record at the server,
              set <code className="font-mono text-xs">APP_BASE_URL</code> in production.env to it, and restart (the
              deploy guide&apos;s Caddy setup gives it https). Until then, use the admin connection or App passwords.
            </AlertDescription>
          </Alert>
        )}
        <section className="grid gap-2">
          <h3 className="text-sm font-medium">Set it up once (about 10 minutes, with your Google Workspace admin account)</h3>
          <Steps
            items={[
              <>
                Open <strong>console.cloud.google.com</strong> and create a project, e.g. <em>NexaReach</em>.
              </>,
              <>
                Go to <strong>Google Auth Platform → Branding</strong> (or &ldquo;OAuth consent screen&rdquo;): app name{" "}
                <em>NexaReach</em>, your support email. Under <strong>Audience</strong> choose <strong>Internal</strong>, so
                only your company&apos;s accounts can use it and Google needn&apos;t review it.
              </>,
              <>
                Under <strong>Data access</strong>, add the scope <Copyable value={s.scope} /> (plus <em>openid</em>,{" "}
                <em>email</em> and <em>profile</em>).
              </>,
              <>
                Under <strong>Clients</strong>, create a client of type <strong>Web application</strong>. Add this as an{" "}
                <strong>Authorized redirect URI</strong>: <Copyable value={s.redirect_uri} />
              </>,
              <>Copy the <strong>Client ID</strong> and <strong>Client secret</strong> into the boxes below and save.</>,
            ]}
          />
        </section>
        <FieldGroup>
          {save.error && (
            <Alert variant="destructive">
              <AlertDescription>{save.error.message}</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor="g-client-id">Client ID</FieldLabel>
            <Input
              id="g-client-id"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="1234567890-abc.apps.googleusercontent.com"
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="g-client-secret">Client secret</FieldLabel>
            <Input
              id="g-client-secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={s.client_secret_set ? "Leave empty to keep the saved one" : "GOCSPX-…"}
              autoComplete="new-password"
            />
            <FieldDescription>
              {s.client_secret_set && s.client_secret_set_at
                ? `Saved ${formatDateTime(s.client_secret_set_at)}. Stored encrypted and never shown again.`
                : "Stored encrypted and never shown again."}
            </FieldDescription>
          </Field>
        </FieldGroup>
      </CardContent>
      <CardFooter className="justify-end">
        <Button
          disabled={save.isPending || (clientId === s.client_id && !secret)}
          onClick={() => save.mutate({ client_id: clientId, client_secret: secret || null, remove_service_account: false })}
        >
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </CardFooter>
    </Card>
  );
}

// --- Admin connection (service account) -------------------------------------------------------------------

function AdminCard({ settings: s }: { settings: Settings }) {
  const [keyFile, setKeyFile] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const save = useSave();
  const test = useMutation({
    mutationFn: () => unwrap(api.POST("/api/google/settings/test", { body: { email: testEmail } })),
  });
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Admin connection</CardTitle>
        <CardDescription>
          The Workspace admin allows NexaReach once; after that anyone adds a company mailbox by typing its address. No
          passwords, no sign-ins.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <Ready ready={s.admin_ready}>
          {s.admin_ready
            ? `Ready, through ${s.service_account_email}${s.service_account_set_at ? ` (saved ${formatDateTime(s.service_account_set_at)})` : ""}.`
            : errorMessage("google_admin_not_set_up")}
        </Ready>
        <Alert>
          <TriangleAlertIcon />
          <AlertDescription>
            This key can open every mailbox in your Google Workspace. NexaReach stores it encrypted and never shows it
            again; don&apos;t keep other copies. If it ever leaks, delete it in Google Cloud (Service accounts → Keys).
          </AlertDescription>
        </Alert>
        <section className="grid gap-2">
          <h3 className="text-sm font-medium">Set it up once (a Google Workspace super admin)</h3>
          <Steps
            items={[
              <>
                In <strong>console.cloud.google.com</strong> (the same project is fine): <strong>IAM &amp; Admin → Service
                accounts → Create service account</strong>, e.g. <em>nexareach-mail</em>. No roles are needed.
              </>,
              <>
                Open it → <strong>Keys → Add key → Create new key → JSON</strong>. A file downloads. (If Google says key
                creation is turned off, an organisation admin must allow it.)
              </>,
              <>Open the file, paste everything into the box below (or choose the file) and save.</>,
              <>
                In <strong>admin.google.com</strong>: <strong>Security → Access and data control → API controls → Manage
                Domain Wide Delegation → Add new</strong>.{" "}
                {s.service_account_client_id ? (
                  <>
                    Client ID: <Copyable value={s.service_account_client_id} />
                  </>
                ) : (
                  <>Client ID: shown here once the key is saved.</>
                )}{" "}
                OAuth scope: <Copyable value={s.scope} /> Then press <strong>Authorize</strong>.
              </>,
              <>Test with a mailbox address below. Google can take a few minutes (rarely up to a day) to apply it.</>,
            ]}
          />
        </section>
        <FieldGroup>
          {save.error && (
            <Alert variant="destructive">
              <AlertDescription>{save.error.message}</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor="g-key">{s.admin_ready ? "Replace the JSON key" : "JSON key file"}</FieldLabel>
            <Textarea
              id="g-key"
              value={keyFile}
              onChange={(e) => setKeyFile(e.target.value)}
              rows={4}
              placeholder='{ "type": "service_account", "project_id": "…", "private_key": "…", … }'
              className="font-mono text-xs"
              spellCheck={false}
            />
            <Input
              type="file"
              accept="application/json,.json"
              aria-label="Choose the JSON key file"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setKeyFile(await file.text());
              }}
            />
          </Field>
        </FieldGroup>
        {s.admin_ready && (
          <section className="grid gap-2">
            <h3 className="text-sm font-medium">Test a mailbox</h3>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="Mailbox address to test"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="sarah@fastnexa.us"
                className="max-w-xs"
              />
              <Button variant="outline" disabled={!testEmail || test.isPending} onClick={() => test.mutate()}>
                {test.isPending ? "Testing…" : "Test"}
              </Button>
            </div>
            {test.data && (
              <p className={test.data.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>
                {test.data.detail}
              </p>
            )}
            {test.error && <p className="text-sm text-destructive">{test.error.message}</p>}
          </section>
        )}
      </CardContent>
      <CardFooter className="justify-end gap-2">
        {s.admin_ready && (
          <Button variant="ghost" disabled={save.isPending} onClick={() => save.mutate({ remove_service_account: true })}>
            Remove the key
          </Button>
        )}
        <Button disabled={save.isPending || !keyFile.trim()} onClick={() => save.mutate({ service_account_json: keyFile, remove_service_account: false })}>
          {save.isPending ? "Saving…" : "Save key"}
        </Button>
      </CardFooter>
    </Card>
  );
}
