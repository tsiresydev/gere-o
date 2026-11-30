# Gère-O mobile

Application React Native / Expo pour le suivi personnel des horaires et des congés. Elle utilise par défaut l'API `https://gere-o-backend.onrender.com/api`, identifiée dans la configuration du frontend existant.

## Lancement

```sh
cd mobile
npm install
npm start
```

Scanner le QR code avec Expo Go sur Android, ou utiliser un émulateur avec `npm run android`. Pour cibler un autre backend HTTPS, définir `EXPO_PUBLIC_API_URL` avant de lancer Expo. Le token est enregistré dans le stockage sécurisé du téléphone.

Cette version comprend l'inscription et la connexion, le tableau de bord, la saisie des horaires pour une journée choisie, la gestion des demandes de congé, le calendrier, les rapports et, pour les administrateurs, la consultation des utilisateurs. Le module cotisations comprend la consultation de la caisse, du journal, des dépenses et des cotisations personnelles, ainsi que la déclaration, la validation, les dépenses, corrections, notifications et la gestion des membres et catégories selon les droits du backend. Les vues et filtres avancés de la version web ne sont pas tous disponibles sur mobile. Aucun APK n'est inclus.
