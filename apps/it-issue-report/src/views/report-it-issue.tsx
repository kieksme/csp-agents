import "@/index.css";

import { Button } from "@alpic-ai/ui/components/button";
import { Input } from "@alpic-ai/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@alpic-ai/ui/components/select";
import { Textarea } from "@alpic-ai/ui/components/textarea";
import { CheckCircle2, MessageSquare, Send } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useSendFollowUpMessage, useUser, useViewState } from "skybridge/web";
import { useCallTool, useToolInfo } from "@/helpers.js";
import {
  CATEGORIES,
  type Category,
  DEFAULT_CATEGORY,
  DEFAULT_URGENCY,
  LIMITS,
  URGENCIES,
  type Urgency,
} from "@/shared.js";

type FormState = {
  category: Category;
  categoryDetail: string;
  subject: string;
  urgency: Urgency;
  description: string;
  contact: string;
};

// Persisted view state: form values + submit bookkeeping.
type StoredState = Partial<FormState> & {
  // Stable per form instance: re-submitting the same form is idempotent.
  submissionId?: string;
  // Survives re-mounts, so a reload cannot create a duplicate ticket.
  submitted?: boolean;
  // Fallback: Absenden wurde per Chat-Nachricht angefragt (Ausgang offen).
  requestedViaChat?: boolean;
};

export default function ReportItIssue() {
  const { theme } = useUser();
  const { input, output, isPending } = useToolInfo<"report-it-issue">();

  // Theme auf Dokumentebene setzen (auch für Portale wie das Select-Popover)
  // und color-scheme an den Host angleichen: Weicht es ab, legt der Browser
  // einen opaken weißen Hintergrund unter das iframe.
  useEffect(() => {
    const root = document.documentElement;
    const dark = theme === "dark";
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
  }, [theme]);

  if (isPending) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">Formular wird vorbereitet…</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <Form
        // Prefill from the LLM's tool input (derived from the chat context).
        initial={{
          category: input?.category ?? DEFAULT_CATEGORY,
          categoryDetail: input?.categoryDetail ?? "",
          subject: input?.subject ?? "",
          urgency: input?.urgency ?? DEFAULT_URGENCY,
          description: input?.description ?? "",
          contact: "",
        }}
        endpointConfigured={output?.endpointConfigured ?? false}
      />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full bg-transparent py-1 text-foreground">
      <h2 className="mb-4 text-sm font-semibold">Auftrag an die interne IT bei Thinkport</h2>
      {children}
    </div>
  );
}

function Form({
  initial,
  endpointConfigured,
}: {
  initial: FormState;
  endpointConfigured: boolean;
}) {
  const [fallbackId] = useState(() => crypto.randomUUID());
  // Persisted and visible to the LLM, so it can see edits the user made.
  const [stored, setStored] = useViewState<StoredState>({
    ...initial,
    submissionId: fallbackId,
  });
  const [touched, setTouched] = useState(false);
  // Tool-level failures (isError result) arrive via onSuccess, not via the
  // hook's isError, which only covers transport errors.
  const [failure, setFailure] = useState<string | null>(null);
  const { callTool, isPending, isError, error } = useCallTool("submit-it-issue");
  const sendFollowUp = useSendFollowUpMessage();

  // The host may restore partial state: fall back to the prefill per field.
  const form: FormState = {
    category: stored?.category ?? initial.category,
    categoryDetail: stored?.categoryDetail ?? initial.categoryDetail,
    subject: stored?.subject ?? initial.subject,
    urgency: stored?.urgency ?? initial.urgency,
    description: stored?.description ?? initial.description,
    contact: stored?.contact ?? initial.contact,
  };
  const submissionId = stored?.submissionId ?? fallbackId;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setStored((prev) => ({ ...form, submissionId, ...prev, [key]: value }));

  const missing = {
    subject: form.subject.trim() === "",
    description: form.description.trim() === "",
  };
  const contactInvalid =
    form.contact.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact.trim());
  const invalid = missing.subject || missing.description || contactInvalid;

  if (stored?.submitted) {
    return (
      <div
        className="flex items-center gap-3 py-4"
        data-llm="IT-Meldung wurde erfolgreich gesendet."
      >
        <CheckCircle2 className="size-6 text-green-600" />
        <div>
          <p className="font-medium">Meldung gesendet</p>
          <p className="text-sm text-muted-foreground">
            Die interne IT hat deine Meldung „{form.subject}“ erhalten.
          </p>
        </div>
      </div>
    );
  }

  const submit = () => {
    setTouched(true);
    if (invalid) return;
    setFailure(null);
    callTool(
      {
        submissionId,
        category: form.category,
        categoryDetail: form.categoryDetail.trim() || undefined,
        subject: form.subject.trim(),
        urgency: form.urgency,
        description: form.description.trim(),
        contact: form.contact.trim() || undefined,
      },
      {
        onSuccess: (data) => {
          if (data.structuredContent?.success !== true) {
            const first = data.content?.[0];
            setFailure(first?.type === "text" ? first.text : "Unbekannter Fehler");
            return;
          }
          setStored((prev) => ({
            ...form,
            submissionId,
            ...prev,
            submitted: true,
          }));
        },
      },
    );
  };

  // Fallback fuer Hosts ohne Tool-Aufrufe aus der View (Fehler "IPC not
  // available"): Die Nutzerin bzw. der Nutzer loest das Absenden per
  // Chat-Nachricht aus. Das Modell ruft dann `confirm-it-issue` mit genau
  // diesen Werten auf. Gleiche submissionId, daher idempotent.
  const submitViaChat = () => {
    setTouched(true);
    if (invalid) return;
    const payload = {
      submissionId,
      category: form.category,
      categoryDetail: form.categoryDetail.trim() || undefined,
      subject: form.subject.trim(),
      urgency: form.urgency,
      description: form.description.trim(),
      contact: form.contact.trim() || undefined,
    };
    sendFollowUp(
      "Bitte sende diese IT-Meldung ab. Ich habe sie im Formular geprüft und bestätige das Absenden. " +
        "Rufe dazu das Tool confirm-it-issue mit genau diesen Werten auf, ohne etwas zu ändern:\n\n" +
        "```json\n" +
        JSON.stringify(payload, null, 2) +
        "\n```",
    ).then(
      () =>
        setStored((prev) => ({
          ...form,
          submissionId,
          ...prev,
          requestedViaChat: true,
        })),
      (e: unknown) =>
        setFailure(
          `Auch der Chat-Weg ist nicht verfügbar${e instanceof Error ? ` (${e.message})` : ""}`,
        ),
    );
  };

  return (
    <form
      // Our own validation shows inline errors; native tooltips would
      // swallow the submit event before it gets there.
      noValidate
      className="flex flex-col gap-4"
      data-llm={`IT-Formular: Kategorie ${form.category}, Dringlichkeit ${form.urgency}, Betreff "${form.subject || "leer"}"`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="1. Kategorie" required>
          <Select value={form.category} onValueChange={(v) => set("category", v as Category)}>
            <SelectTrigger className="bg-transparent">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Details zur Kategorie">
          <Input
            value={form.categoryDetail}
            onChange={(e) => set("categoryDetail", e.target.value)}
            placeholder="z. B. Teams"
            maxLength={LIMITS.categoryDetail}
            className="bg-transparent"
          />
        </Field>
      </div>

      <Input
        label="2. Betreff (Kurzbeschreibung des Problems)"
        required
        value={form.subject}
        onChange={(e) => set("subject", e.target.value)}
        maxLength={LIMITS.subject}
        className="bg-transparent"
        error={touched && missing.subject ? "Pflichtfeld" : undefined}
      />

      <Field label="3. Dringlichkeit" required>
        <Select value={form.urgency} onValueChange={(v) => set("urgency", v as Urgency)}>
          <SelectTrigger className="bg-transparent">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {URGENCIES.map((u) => (
              <SelectItem key={u} value={u}>
                {u}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Textarea
        label="4. Problembeschreibung (Was? Warum? Wer? Wann? Wo? Welche Auswirkung?)"
        required
        rows={5}
        value={form.description}
        onChange={(e) => set("description", e.target.value)}
        maxLength={LIMITS.description}
        className="bg-transparent"
        error={touched && missing.description ? "Pflichtfeld" : undefined}
      />

      <Input
        label="Kontakt (E-Mail, optional)"
        type="email"
        value={form.contact}
        onChange={(e) => set("contact", e.target.value)}
        maxLength={LIMITS.contact}
        className="bg-transparent"
        placeholder="vorname.nachname@thinkport.digital"
        error={touched && contactInvalid ? "Ungültige E-Mail" : undefined}
      />

      {!endpointConfigured && (
        <p className="text-sm text-amber-600" role="alert">
          Kein Endpunkt konfiguriert (ISSUE_WEBHOOK_URL): Absenden schlägt fehl.
        </p>
      )}
      {(failure !== null || isError) && (
        <p className="text-sm text-destructive" role="alert">
          Senden fehlgeschlagen
          {failure ? `: ${failure}` : error instanceof Error ? `: ${error.message}` : ""}. Bitte
          erneut versuchen.
        </p>
      )}
      {isError && (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">
            Dein Client kann das Formular nicht selbst absenden. Du kannst das Absenden stattdessen
            im Chat auslösen.
          </p>
          <div>
            <Button
              type="button"
              variant="secondary"
              icon={<MessageSquare />}
              onClick={submitViaChat}
            >
              Über den Chat absenden
            </Button>
          </div>
        </div>
      )}
      {stored?.requestedViaChat && (
        <p className="text-sm text-muted-foreground" role="status">
          Absenden wurde im Chat angefragt. Die Bestätigung erscheint dort.
        </p>
      )}

      <div className="flex justify-end">
        <Button type="submit" variant="secondary" icon={<Send />} loading={isPending}>
          Absenden
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  const labelId = useId();
  return (
    // Group + aria-labelledby: gives selects/inputs without <label> an accessible name.
    <div className="flex flex-col gap-1.5" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="text-sm font-medium">
        {label}
        {required && <span className="ml-1 text-destructive">*</span>}
      </span>
      {children}
    </div>
  );
}
