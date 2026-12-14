# Création sécurisée des comptes livreurs

La fonction `create-courier` doit être déployée sur le projet Supabase SheinyDist avant d'utiliser le formulaire administrateur.

## Déploiement

Depuis la racine du dépôt, après installation et connexion à Supabase CLI :

```powershell
npx supabase functions deploy create-courier --project-ref xavmazuebuqabzvzksru
```

La fonction exige une session Auth valide et vérifie dans `profiles` que l'appelant est un administrateur actif. Elle crée le compte Auth côté serveur, puis attribue le rôle `courier` au profil. La clé de service n'est jamais envoyée au navigateur.

## Utilisation

Dans SheinyDist, ouvrir **Gestion des livreurs**, saisir le nom, le téléphone, l'adresse e-mail et un mot de passe provisoire d'au moins 10 caractères. Transmettre les identifiants au livreur par un canal privé.
