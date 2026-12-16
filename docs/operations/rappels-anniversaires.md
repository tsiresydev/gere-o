# Rappels d’anniversaire

Deux rappels automatiques par e-mail pour la caisse commune, basés sur les **membres de la caisse** (pas sur les comptes Gere-o).

## Règles

| Rappel | Déclencheur | Contenu |
|---|---|---|
| Mensuel | 1ᵉʳ jour ouvrable du mois, 10 h Madagascar (si non ouvrable → jour ouvrable suivant pour le J-7) | Récapitulatif de tous les anniversaires du mois |
| J-7 | « Anniversaire − 7 jours », reporté au **premier jour ouvrable suivant** si le jour tombe week-end ou jour férié, 10 h Madagascar | Annonce d’un anniversaire dans une semaine |
| Jour J | Le jour même de l’anniversaire (même week-end ou jour férié), 10 h Madagascar | « Joyeux anniversaire » + rappel de ne pas oublier le goûter |

- **Destinataires** : le ou les membres **fêtés** (anniversaire concerné) en destinataire « À », tous les autres membres **actifs** en **copie cachée (BCC)** — un seul envoi par événement.
- **Aucun anniversaire dans le mois → aucun mail** (le récapitulatif n’est pas envoyé).
- Cas particuliers : 29 février → célébré le **28 février** les années non bissextiles ; anniversaire entre le 1ᵉʳ et le 7 → J-7 dans le mois précédent.
- Sans année : seul le jour + mois sont stockés (`birthDay`, `birthMonth` sur `contribution_members`).

## Automatisation (GitHub Actions)

Workflow : `.github/workflows/birthday-reminders.yml`

- Cron `0,20,45 7 * * *` → 10 h 00, 10 h 20 et 10 h 45 à Madagascar (UTC+3), le 7 de chaque mois (les tentatives suivantes ne renvoient rien grâce à l’idempotence).
- Déclenche manuel : *Run workflow* avec l’option `force=true` pour forcer l’envoi hors créneau.
- Authentification : `Authorization: Bearer $REMINDER_TRIGGER_SECRET` (secret identique Render ↔ GitHub, jamais exposé).

## Endpoint de déclenchement

```bash
curl -X POST \
  -H "Authorization: Bearer $REMINDER_TRIGGER_SECRET" \
  "https://gere-o-backend.onrender.com/api/scheduled/birthday-reminders?force=true"
```

- Réponse type : `{ "monthly": { "eligible": 2, "sent": 1 }, "weekly": { "eligible": 0, "sent": 0 }, "jourJ": { "eligible": 1, "sent": 1 }, "skipped": null }`
- Sans secret valide : `503` (secret absent) ou `401` (mauvais secret).
- `force=true` : ignore le contrôle de jour/heure pour le récapitulatif mensuel, les relances J-7 du jour et les souhaits jour J du jour.

## Idempotence et journal

- Clés uniques dans `notification_logs` :
  - `anniversaire-mensuel:AAAA-MM`
  - `anniversaire-semaine:<idMembre>:AAAA`
  - `anniversaire-jour:<idMembre>:AAAA`
- Statuts `PENDING → SENT` (ou `FAILED`), retries automatiques au passage suivant du cron et par le processeur de notifications ; jamais de doublon d’envoi.
- Journal visible dans **Caisse commune → Journal des notifications** (libellés « Anniversaires du mois », « Anniversaire (J-7) » et « Anniversaire (jour J) »).

## Anniversaires des membres

- **Affichage** : tableau de bord web et mobile → carte « Anniversaires du mois » (`GET /api/birthdays/current-month`, membres actifs du mois, triés par jour, repère « Aujourd’hui »).
- **Édition** : *Caisse commune → Membres participants → Modifier* — champs « Jour de naissance » et « Mois de naissance » (les deux ensemble ou vides).
- **Import initial** : `backend/scripts/import-birthdays.ts` (fichier `birth.txt`, **non versionné**).

```bash
cd backend
npx ts-node scripts/import-birthdays.ts              # à blanc (rapport)
npx ts-node scripts/import-birthdays.ts --apply      # écrit en base
```

Association des lignes : e-mail + prénom cohérents, sinon prénom, sinon e-mail ; les lignes en doublon sont signalées en `[conflit]`.

## Jours fériés

Week-ends + fériés publics Madagascar (`date-holidays`) + jours déclarés dans `REMINDER_EXTRA_HOLIDAYS` (format `AAAA-MM-JJ,AAAA-MM-JJ`, optionnel).
