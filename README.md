# SheinyDist

Application de gestion et de suivi des livraisons pour Android, iOS et web.

## Modules
- apps/mobile : application Expo / React Native
- apps/admin : tableau de bord web React + Vite
- packages/shared : types partagés

## Configuration
Copier .env.example dans les dossiers des applications et renseigner les variables Supabase. Utiliser uniquement la clé publishable/anon dans les clients. Ne jamais exposer la clé service_role.

## Démarrage
Installer Node.js 20+, puis lancer npm install. Pour le web : npm run admin:dev. Pour le mobile : npm run mobile:start.

Le schéma Supabase initial de SheinyDist est déjà en place. Cette première livraison contient les fondations de connexion et de contrôle des rôles ; les fonctions opérationnelles seront ajoutées progressivement.