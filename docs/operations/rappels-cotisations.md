# Rappels de cotisations

Le premier jour ouvrable du mois à partir de 8 h à Madagascar (`Indian/Antananarivo`, UTC+3), chaque membre actif ayant des cotisations non payées depuis janvier 2026 jusqu'à la fin du mois précédent reçoit un rappel individuel sans copie. Un paiement anticipé est pris en compte ; le mois courant n'est jamais inclus. Aucun rappel n'est créé pour un membre à jour ou désactivé.

Les jours fériés nationaux proviennent des données Madagascar du paquet `date-holidays`. Les fêtes mobiles sont calculées par cette bibliothèque. Pour les jours chômés exceptionnels ou rectifications officielles, configurer `REMINDER_EXTRA_HOLIDAYS` sur Render : liste de dates `AAAA-MM-JJ` séparées par des virgules. Cette liste ajoute des dates ; elle ne retire pas celles du calendrier. Vérifier régulièrement les annonces officielles et mettre à jour la dépendance si nécessaire.

## Activation

1. Générer un secret aléatoire d'au moins 32 caractères, par exemple `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Ne pas le committer ni le communiquer par messagerie.
2. Configurer `REMINDER_TRIGGER_SECRET` avec cette valeur dans les variables secrètes du service backend Render.
3. Configurer le même secret dans GitHub : dépôt → Settings → Secrets and variables → Actions → secret `REMINDER_TRIGGER_SECRET`.
4. Déployer le backend et activer GitHub Actions. Le workflow `.github/workflows/contribution-reminders.yml` appelle l'endpoint sécurisé à 05:00, 05:20 et 05:45 UTC les dix premiers jours du mois. Le backend vérifie lui-même le premier jour ouvrable et l'heure locale. Les appels ultérieurs du même jour servent aux nouvelles tentatives.
5. Vérifier les exécutions du workflow et le journal des notifications. Un envoi réel requiert que la configuration SMTP existante soit opérationnelle depuis Render ; la configuration des rapports est réutilisée, sans copie automatique.

Un déclenchement manuel du workflow reste soumis aux mêmes restrictions de date et d'heure. Les erreurs d'envoi font échouer le workflow ; les rappels sont réessayés uniquement par le déclencheur après recalcul des mois impayés, au maximum cinq tentatives. Si toutes les tentatives échouent ou si les trois déclenchements sont manqués, une intervention est nécessaire ; aucun rattrapage automatique les jours suivants n'est prévu. Les horaires GitHub Actions et la mise en route de Render peuvent ajouter un délai après 8 h.

Chaque rappel possède une clé unique par membre et mois de référence. Une prise en charge atomique évite les envois simultanés. Comme avec tout SMTP sans accusé transactionnel, un arrêt après acceptation du message mais avant l'enregistrement de son succès peut néanmoins conduire à un doublon lors d'une reprise.

## Reprise des notifications de validation

La validation est enregistrée sans attendre SMTP ; son journal de notification est créé dans la même transaction. Le processeur local tente l'envoi et réessaie les échecs tant que le backend est actif. Le workflow `notification-retry.yml` réveille aussi le service toutes les 15 minutes et déclenche le traitement des notifications ordinaires à l'aide du même secret `REMINDER_TRIGGER_SECRET` sur GitHub et Render. Il ne traite pas les rappels de cotisations, dont les règles de date restent distinctes.

GitHub Actions peut prendre du retard et le workflow n'est opérationnel que si le secret est configuré aux deux endroits. Les notifications ayant atteint cinq tentatives nécessitent une intervention dans le journal ; consultez les erreurs SMTP. Un statut de workflow réussi confirme seulement que le traitement a été lancé, pas que chaque mail a été envoyé. Vérifiez le statut de la notification dans le journal. Un arrêt entre l'acceptation SMTP et l'enregistrement du succès peut exceptionnellement entraîner un doublon.

## Envoi des mails sur Render gratuit

Depuis le 26 septembre 2025, les services web Render au plan gratuit bloquent le trafic SMTP sortant sur les ports `25`, `465` et `587`. La connexion expire au lieu d'être refusée immédiatement, ce qui produit exactement `Error: Connection timeout` dans les journaux. Ce n'est ni un mot de passe Gmail incorrect ni un défaut de validation : la cotisation est bien enregistrée et le journal de caisse est correct.

### Option recommandée : Brevo API HTTPS (gratuite)

`EmailService` supporte désormais `EMAIL_PROVIDER=brevo`. L'envoi passe par l'API HTTPS Brevo (`https://api.brevo.com/v3/smtp/email`, port 443), compatible Render Free.

1. Créer un compte Brevo gratuit (300 emails/jour).
2. Dans Brevo, ajouter et **vérifier l'expéditeur** `SMTP_FROM` (ex. `tsiresy.madasoftware@gmail.com`). Brevo envoie un mail de confirmation ; il faut cliquer le lien de validation.
3. Créer une clé API Brevo (SMTP & API > API Keys).
4. Sur Render, configurer les variables d'environnement :
   - `EMAIL_PROVIDER=brevo`
   - `BREVO_API_KEY=<clé API>`
   - `SMTP_FROM=tsiresy.madasoftware@gmail.com` (ou l'expéditeur vérifié)
   - `EMAIL_REPORT_BCC=tsiresyrabekoto@gmail.com` (optionnel)
5. Redéployer le backend. Tester avec un rapport, puis vérifier `SENT` dans le journal des notifications.

### Alternative : Render payant + SMTP

Passer le service backend Render à un plan payant et conserver Gmail SMTP sur le port `465` (`secure: true`) ou `587` (`secure: false`) avec `EMAIL_PROVIDER=smtp`. Le port `25` reste bloqué sur tous les plans.

Tant que la configuration mail n'est pas corrigée, les nouvelles notifications épuiseront leurs cinq tentatives puis resteront en `FAILED`. Après correction, utilisez le bouton **Réessayer** du journal des notifications : une relance manuelle réarme désormais le compteur même après cinq échecs. Vérifiez le statut `SENT` dans le journal avant de considérer le mail comme envoyé.
