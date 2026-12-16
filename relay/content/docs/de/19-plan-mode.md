# Planungsmodus

Der Planungsmodus ist eine strukturierte Planungsphase: Der Agent erkundet die Codebasis und entwirft einen Umsetzungsansatz, bevor er Code schreibt. Nutzen Sie ihn für Aufgaben, bei denen der richtige Ansatz wirklich unklar ist und Ihre Rückmeldung vor dem Programmieren erhebliche Nacharbeit erspart.

---

## Was der Planungsmodus tut

Wenn der Planungsmodus aktiv ist, geht der Agent so vor:

1. Er liest und durchsucht die Codebasis, um bestehende Muster und die Architektur zu verstehen
2. Er entwirft einen Umsetzungsansatz und schreibt ihn in die Plandatei
3. Er kann `ask_user_question` verwenden, um bestimmte Fragen zu klären
4. Er ruft `exit_plan_mode` auf, um Ihnen den Plan zur Genehmigung vorzulegen

Der Planungsmodus ist bis auf die Plandatei schreibgeschützt: Änderungen an der Plandatei (`plan.md` im Sitzungsverzeichnis) werden automatisch genehmigt, Änderungen an jeder anderen Datei werden sofort abgelehnt — der Tool-Aufruf schlägt mit einer kurzen Meldung fehl, die die Plandatei als einzigen bearbeitbaren Pfad nennt. Das gilt in jedem Berechtigungsmodus, auch bei „Immer genehmigen“. Die Trennung von Planung und Umsetzung lässt Sie den Ansatz prüfen und korrigieren, bevor Code geschrieben wird.

---

## So wechseln Sie in den Planungsmodus

### Wechsel durch den Agenten

Der Agent wechselt in den Planungsmodus, wenn er feststellt, dass eine Aufgabe wirklich unklar ist. Er ruft das Tool `enter_plan_mode` auf, das Ihre Genehmigung braucht, bevor der Planungsmodus aktiv wird. Lehnen Sie ab, bleibt der Agent im normalen Modus.

**Gute Anlässe für den Planungsmodus:**

- „Add user authentication to the app“ -- wirklich unklar (Sitzung vs. JWT, Token-Speicherung, Middleware-Struktur)
- „Redesign the data pipeline“ -- größere Umstrukturierung, bei der der falsche Ansatz erheblichen Aufwand verschwendet
- „Add caching to the API“ -- mehrere vernünftige Ansätze (Redis vs. im Speicher vs. dateibasiert)
- „Add real-time updates“ -- Architekturentscheidung (WebSockets vs. SSE vs. Polling)

**Nicht geeignet für den Planungsmodus:**

- „Add a delete button to the user profile“ -- klarer Umsetzungsweg
- „Fix the typo in the README“ -- unkompliziert
- „Update the error handling in the API“ -- einfach loslegen, bei Bedarf gezielte Fragen stellen
- „Can we work on the search feature?“ -- der Benutzer möchte anfangen, nicht planen

### Wechsel durch den Benutzer

Sie können den Planungsmodus auf zwei Arten selbst aktivieren:

- **`/plan`** -- Wechselt in den Planungsmodus. Er wird aktiv, wenn Sie Ihren nächsten Prompt senden. Mit `/plan <description>` wechseln Sie in den Planungsmodus und starten in einem Schritt einen Turn mit dieser Beschreibung.
- **Shift+Tab** -- Schaltet den Sitzungsmodus durch: Normal, dann Plan, dann Immer genehmigen, dann zurück zu Normal. Von Normal aus landet ein einzelner Druck auf Plan.

Sobald ein Plan existiert, öffnen Sie mit **`/view-plan`** (Aliase `/show-plan`, `/plan-view`) seine gespeicherte Vorschau erneut.

---

## Die Plandatei

Der Plan wird in `plan.md` im Sitzungsverzeichnis geschrieben (`~/.crok/sessions/<cwd>/<session-id>/plan.md`, wobei `<cwd>` ein kodierter Verzeichnisname ist, nicht der wörtliche Pfad).

Die Plandatei enthält:

- Einen Abschnitt **Context**, der erklärt, warum die Änderung vorgenommen wird
- Den empfohlenen Ansatz (nicht jede Alternative)
- Die Pfade der wichtigsten zu ändernden Dateien
- Bestehende Funktionen und Hilfsmittel zur Wiederverwendung, mit ihren Dateipfaden
- Einen Verifikationsabschnitt, der beschreibt, wie die Änderungen Ende-zu-Ende getestet werden

---

## Plangenehmigung

Wenn der Agent die Planung abschließt, ruft er das Tool `exit_plan_mode` auf. Das Tool liest die Plandatei von der Festplatte, und die TUI öffnet eine scrollbare Vorschau des Plans mit einer Aktionsleiste am unteren Rand.

Beendet der Agent den Modus, ohne einen Plan zu schreiben (leere oder fehlende `plan.md`), öffnet sich dieselbe Genehmigungsansicht trotzdem mit einer klaren Meldung für den leeren Zustand, sodass Sie genehmigen und mit der Umsetzung beginnen, Änderungen anfordern (den Agenten zurück in die Planung schicken) oder beenden können. Im Minimalmodus wird der Hinweis auf den leeren Plan in den Scrollback geschrieben, und die Kopfzeile der Steuerleiste lautet **Noch kein Plan geschrieben**.

### Den Plan prüfen

Scrollen Sie im Plan mit den Pfeiltasten oder `j`/`k`. Die Aktionsleiste zeigt diese Tastenkürzel:

| Tastenkürzel | Aktion                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------- |
| `a`      | Genehmigt den Plan und beginnt mit der Umsetzung. Bei ausstehenden Kommentaren lautet die Beschriftung `approve w/ comments`, und sie werden zusammen mit der Genehmigung gesendet. |
| `s`      | Fordert Änderungen an. Der Fokus wechselt zum Prompt, damit Sie Überarbeitungshinweise eingeben können; senden Sie sie mit `Enter`. |
| `c`      | Kommentiert die ausgewählte Zeile oder den ausgewählten Zeilenbereich.                               |
| `y`      | Kopiert den vollständigen Plan in die Zwischenablage.                                                |
| `q`      | Beendet den Plan -- verwirft ihn ohne Genehmigung und schaltet den Planungsmodus aus.                |

Mit `Tab` wechseln Sie den Fokus zwischen Planvorschau und Prompt.

Solange die Genehmigungsansicht offen ist, funktioniert `Ctrl+P` (Befehlspalette → Modell) weiterhin, um das Modell zu wechseln, bevor Sie mit `a` genehmigen.

### Feedback geben

Die Genehmigungsansicht hat drei Fokuszustände:

- **Vorschau**: Scrollen Sie im Plan und wählen Sie Zeilen zum Kommentieren aus.
- **Kommentieren**: Fügen Sie dem ausgewählten Zeilenbereich einen Inline-Kommentar hinzu (drücken Sie `c` oder `Enter` auf einer Zeile).
- **Prompt**: Geben Sie freie Überarbeitungshinweise ein.

Mit `Tab` wechseln Sie zwischen Vorschau und Prompt. Wenn Sie Feedback senden -- Inline-Kommentare, freie Hinweise oder beides --, erhält der Agent es und überarbeitet den Plan. Der Planungsmodus bleibt aktiv, sodass Sie iterieren können. Ein vollständiger Pager-Befehl, der im Prompt eingegeben wird (zum Beispiel `/feedback <text>` oder `/compact`), wird als Befehl ausgeführt, statt als Hinweis gesendet zu werden; die Prüfung bleibt offen. Ein Druck auf `a`, während ein solcher Befehl im Prompt steht, wird abgelehnt, bis Sie ihn mit Enter ausführen oder löschen.

### Die Genehmigungsansicht verlassen

Mit `Esc` bringen Sie den Fokus vom Prompt zurück zur Planvorschau. Um die Genehmigung zu schließen, ohne zu genehmigen oder Feedback zu senden, drücken Sie `q`, um den Plan zu beenden. Beenden verwirft den vorgeschlagenen Plan und schaltet den Planungsmodus aus.

---

## Lebenszyklus des Planungsmodus

Der Zustandsautomat des Planungsmodus hat vier Zustände:

| Zustand        | Beschreibung                                                   |
| -------------- | -------------------------------------------------------------- |
| `Inactive`     | Normaler Betriebsmodus. Keine Einschränkungen des Planungsmodus. |
| `Pending`      | Der Client hat den Planungsmodus eingeschaltet, aber noch kein Prompt wurde gesendet. |
| `Active`       | Der Planungsmodus ist aktiv. Änderungen an der Plandatei werden automatisch genehmigt; Änderungen an anderen Dateien werden abgelehnt. |
| `ExitPending`  | Der Benutzer hat den Planungsmodus ausgeschaltet, während ein Turn läuft. |

Übergänge:

```
Inactive    --> Active   (enter_plan_mode tool called and approved -- skips Pending)
Inactive    --> Pending  (you toggle plan mode on with /plan or Shift+Tab)
Pending     --> Active   (your first prompt activates plan mode)
Active      --> Inactive (exit_plan_mode approved, or you toggle plan mode off when idle)
Active      --> ExitPending (you toggle plan mode off while a turn is in-flight)
ExitPending --> Inactive (after the turn completes)
```

Der Zustand des Planungsmodus wird auf der Festplatte gespeichert und übersteht Neustarts des Prozesses. Übergangszustände (`Pending`, `ExitPending`) werden bei einem Neustart auf `Inactive` zurückgesetzt, da sie von laufenden Interaktionen abhängen.

---

## Änderungen während des Planungsmodus

Im aktiven Planungsmodus werden Änderungen an der Plandatei ohne Nachfrage automatisch genehmigt, sodass der Agent den Plan frei überarbeiten kann. Änderungen an **jeder anderen Datei werden abgelehnt**, bevor sie ausgeführt werden — der Agent erhält eine kurze Meldung, die die Plandatei als einzigen bearbeitbaren Pfad nennt.

Diese Durchsetzung ist unabhängig vom Berechtigungsmodus:

- **„Immer genehmigen“ (Yolo) bleibt unter dem Planungsmodus scharf geschaltet.** Tools ohne Bearbeitung (Bash-Befehle, Lesezugriffe, MCP-Tools) laufen weiterhin automatisch, aber Dateiänderungen sind blockiert, bis Sie das Verlassen des Planungsmodus genehmigen. Sobald der Plan genehmigt ist, gilt „Immer genehmigen“ für die Umsetzung wieder.
- Bash-Befehle werden nicht auf Dateischreibzugriffe geprüft — der Planungsmodus blockiert die Bearbeitungs-Tools, nicht die Shell-Umleitung.
- Subagents fallen nicht unter das Bearbeitungs-Gate des Planungsmodus der übergeordneten Sitzung. Jeder Subagent startet mit einem frischen Planungsmodus-Tracker (`Inactive`), sodass ein `general-purpose`-Subagent (oder ein anderer mit Schreibrechten) Dateien bearbeiten kann, während die übergeordnete Sitzung noch im Planungsmodus ist — und er erbt den Berechtigungsmodus der übergeordneten Sitzung (einschließlich „Immer genehmigen“). Schreibgeschützte Typen wie `explore` bleiben durch ihr eigenes Toolset begrenzt.

Das Status-Flag zeigt `plan`, solange der Planungsmodus aktiv ist. Ist darunter „Immer genehmigen“ aktiviert, erscheint dessen Flag wieder, wenn der Planungsmodus endet.

---

## Planungsmodus und Kompaktierung

Läuft `/compact` während einer Sitzung im aktiven Planungsmodus, bleibt der Zustand des Planungsmodus erhalten. Der kompaktierte Kontext enthält eine Erinnerung, dass der Planungsmodus aktiv ist, sodass der Agent nach der Kompaktierung weiter plant.

---

## Wann der Planungsmodus sinnvoll ist

**Nutzen Sie den Planungsmodus für:**

- Aufgaben mit erheblicher architektonischer Unklarheit (mehrere vernünftige Ansätze)
- Unklare Anforderungen, die vor der Umsetzung erkundet werden müssen
- Umstrukturierungen mit großer Wirkung, bei denen der falsche Ansatz erheblichen Aufwand verschwendet

**Verzichten Sie auf den Planungsmodus bei:**

- Aufgaben mit klarem Umsetzungsweg
- Fehlerbehebungen, bei denen die Korrektur offensichtlich ist, sobald man den Fehler versteht
- Funktionen, die bestehenden Konventionen folgen
- Unkomplizierten Änderungen (Umbenennen, Formatieren, Tests hinzufügen)
- Recherche- und Erkundungsaufgaben (nutzen Sie stattdessen Subagents)
