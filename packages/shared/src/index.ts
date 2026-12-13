export type AppRole = "admin" | "courier" | "customer";
export type ShipmentStatus = "created" | "pickup_scheduled" | "picked_up" | "at_depot" | "out_for_delivery" | "delivered" | "delivery_failed" | "returned" | "cancelled";
export const roleLabels: Record<AppRole,string> = { admin:"Administrateur", courier:"Livreur", customer:"Client" };
export const shipmentStatusLabels: Record<ShipmentStatus,string> = { created:"Créé", pickup_scheduled:"Enlèvement programmé", picked_up:"Colis récupéré", at_depot:"Au dépôt", out_for_delivery:"En cours de livraison", delivered:"Livré", delivery_failed:"Échec de livraison", returned:"Retourné", cancelled:"Annulé" };
