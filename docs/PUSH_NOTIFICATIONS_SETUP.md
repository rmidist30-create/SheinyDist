# Activer les notifications push SheinyDist

Le code mobile, la table de jetons et la fonction Supabase sont préparés. Les notifications push réelles nécessitent encore un projet Expo/EAS, les identifiants de notification des plateformes et le webhook Supabase.

## 1. Lier l'application à Expo

Depuis un terminal Windows, ouvrir le dossier du projet mobile :

```powershell
cd C:\Users\PC\Documents\GitHub\SheinyDist\apps\mobile
npx eas-cli login
npx eas-cli init
```

Créer/choisir un compte Expo, puis accepter la création ou l'association du projet SheinyDist. EAS ajoute un identifiant de projet dans `app.json` sous `expo.extra.eas.projectId`. Ne pas inventer cet identifiant.

## 2. Configurer les identifiants de notification

- Android : configurer les identifiants Firebase Cloud Messaging (FCM v1) dans EAS Credentials.
- iPhone : configurer une clé Apple Push Notification service (APNs) dans EAS Credentials.
- Les clés privées restent dans Expo/EAS; ne pas les coller dans GitHub, dans l'application ou dans une conversation.

Documentation officielle : https://docs.expo.dev/push-notifications/push-notifications-setup/

## 3. Créer une application installable

Pour Android :

```powershell
npx eas-cli build --platform android --profile preview
```

Pour iPhone, il faut un compte Apple Developer et les certificats correspondants :

```powershell
npx eas-cli build --platform ios --profile preview
```

Les notifications push à distance ne fonctionnent pas dans Expo Go depuis SDK 53; il faut installer une vraie compilation EAS sur le téléphone.

## 4. Relier Supabase aux notifications push

Dans le tableau de bord Supabase du projet SheinyDist :

1. Ouvrir **Database > Webhooks**.
2. Créer un webhook nommé `notifications-to-push`.
3. Table : `public.notifications`; événement : **INSERT**.
4. Type de destination : **Supabase Edge Function**.
5. Fonction : `send-push-notification`; méthode : **POST**.
6. Ajouter l'en-tête d'autorisation avec la clé de service du projet via l'option intégrée **Add auth header with service key**. Ne pas écrire cette clé dans le code ni dans GitHub.
7. Enregistrer le webhook.

La fonction `send-push-notification` est déjà déployée sur le projet Supabase avec la vérification JWT activée. Elle cherche les appareils du destinataire et transmet le titre et le message au service Expo.

## 5. Test

Après installation sur un téléphone physique et acceptation de l'autorisation système :
- se connecter à SheinyDist;
- vérifier qu'un jeton est enregistré dans `public.device_push_tokens`;
- créer une notification de test en modifiant le statut d'un colis de test;
- vérifier l'arrivée de la notification sur le téléphone.

## Sécurité

- `device_push_tokens` applique RLS : chaque utilisateur ne gère que ses propres jetons.
- La fonction utilise la clé de service uniquement côté serveur.
- À la déconnexion, l'application supprime le jeton de l'appareil associé à la session.
- Aucun secret Expo ou Supabase n'est commité dans le dépôt.
