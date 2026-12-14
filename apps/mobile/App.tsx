import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, PanResponder, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import Svg, { Path } from "react-native-svg";
import * as ImagePicker from "expo-image-picker";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { supabase } from "./src/lib/supabase";

type AppNotification = { id:string; title:string; body:string; notification_type:string; read_at:string|null; created_at:string };
type Shipment = {
  id: string; tracking_code: string; assigned_courier_id: string | null;
  sender_name: string; sender_phone: string; pickup_address: string;
  recipient_name: string; recipient_phone: string; delivery_address: string;
  city: string; description: string | null; cod_amount: number;
  delivery_fee: number; status: string; created_at: string;
};
type CourierRoute = { id:string; name:string; route_date:string; status:string; start_address:string|null };
type CourierRouteStop = { id:string; route_id:string; shipment_id:string|null; pickup_request_id:string|null; position:number; stop_type:string; address:string; contact_name:string|null; contact_phone:string|null; status:string };
const statuses: Record<string,string> = {
  created:"Créé", pickup_scheduled:"Collecte programmée", picked_up:"Enlevé",
  at_depot:"Au dépôt", out_for_delivery:"En livraison", delivered:"Livré",
  delivery_failed:"Échec de livraison", returned:"Retourné", cancelled:"Annulé"
};
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});
const esc=(v:unknown)=>String(v??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));


type SignaturePadProps = { paths: string[]; onChange: (paths: string[]) => void };
function SignaturePad({ paths, onChange }: SignaturePadProps) {
  const current = React.useRef("");
  const pathsRef = React.useRef(paths);
  pathsRef.current = paths;
  const responder = React.useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      const { locationX, locationY } = event.nativeEvent;
      current.current = `M ${locationX.toFixed(1)} ${locationY.toFixed(1)}`;
      onChange([...pathsRef.current, current.current]);
    },
    onPanResponderMove: (event) => {
      const { locationX, locationY } = event.nativeEvent;
      current.current += ` L ${locationX.toFixed(1)} ${locationY.toFixed(1)}`;
      onChange([...pathsRef.current.slice(0, -1), current.current]);
    },
    onPanResponderRelease: () => { current.current = ""; }
  })).current;
  return <View style={s.signaturePad} {...responder.panHandlers}>
    <Svg width="100%" height="100%" viewBox="0 0 320 140">
      {paths.map((path, index) => <Path key={index} d={path} stroke="#17231d" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
    </Svg>
    {paths.length===0 && <Text style={s.signatureHint}>Signature du destinataire ici</Text>}
  </View>;
}
function asciiBytes(input: string) {
  const bytes = new Uint8Array(input.length);
  for (let i=0; i<input.length; i++) bytes[i] = input.charCodeAt(i);
  return bytes;
}

export default function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<any>(null);
  const [role, setRole] = useState("customer");
  const [loading, setLoading] = useState(true);
  const [shipments,setShipments]=useState<Shipment[]>([]);
  const [notifications,setNotifications]=useState<AppNotification[]>([]);
  const [notificationsBusy,setNotificationsBusy]=useState(false);
  const [expoPushToken,setExpoPushToken]=useState<string|null>(null);
  const [courierRoutes,setCourierRoutes]=useState<CourierRoute[]>([]);
  const [courierRouteStops,setCourierRouteStops]=useState<CourierRouteStop[]>([]);
  const [refreshing,setRefreshing]=useState(false);
  const [pdfBusy,setPdfBusy]=useState<string|null>(null);
  const [expenseAmount,setExpenseAmount]=useState("");
  const [expenseCategory,setExpenseCategory]=useState("fuel");
  const [expenseDescription,setExpenseDescription]=useState("");
  const [expenseRows,setExpenseRows]=useState<any[]>([]);
  const [savingExpense,setSavingExpense]=useState(false);
  const [cashRows,setCashRows]=useState<any[]>([]);
  const [remittanceAmount,setRemittanceAmount]=useState("");
  const [remittanceNotes,setRemittanceNotes]=useState("");
  const [remittanceMethod,setRemittanceMethod]=useState("cash");
  const [savingRemittance,setSavingRemittance]=useState(false);
  const [cashCollected,setCashCollected]=useState(false);
  const [showScanner,setShowScanner]=useState(false);
  const [scanLocked,setScanLocked]=useState(false);
  const [scanResult,setScanResult]=useState<Shipment|null>(null);
  const [trackingCode,setTrackingCode]=useState("");
  const [trackingShipment,setTrackingShipment]=useState<Shipment|null>(null);
  const [trackingEvents,setTrackingEvents]=useState<any[]>([]);
  const [trackingBusy,setTrackingBusy]=useState(false);
  const [customerReturns,setCustomerReturns]=useState<any[]>([]);
  const [returnReason,setReturnReason]=useState("damaged");
  const [returnDescription,setReturnDescription]=useState("");
  const [returnBusy,setReturnBusy]=useState(false);
  const [cameraPermission,requestCameraPermission]=useCameraPermissions();



  const [proofShipment,setProofShipment]=useState<Shipment|null>(null);
  const [proofRecipient,setProofRecipient]=useState("");
  const [proofNote,setProofNote]=useState("");
  const [proofPhoto,setProofPhoto]=useState<string|null>(null);
  const [proofSignature,setProofSignature]=useState<string[]>([]);
  const [proofGps,setProofGps]=useState<{latitude:number;longitude:number}|null>(null);
  const [proofBusy,setProofBusy]=useState(false);

  const expenseCategories=[["fuel","Carburant"],["maintenance","Entretien"],["toll","Péage"],["parking","Parking"],["phone","Téléphone"],["other","Autre"]];
  const loadExpenses=useCallback(async()=>{
    if(!session?.user?.id || role!=="courier") return;
    const {data,error}=await supabase.from("expenses").select("id,category,amount,expense_date,description,status,rejection_reason").eq("courier_id",session.user.id).order("expense_date",{ascending:false});
    if(error) Alert.alert("Dépenses",error.message); else setExpenseRows(data??[]);
  },[session,role]);
  const submitExpense=async()=>{
    const amount=Number(expenseAmount.replace(",","."));
    if(!Number.isFinite(amount)||amount<=0){Alert.alert("Montant invalide","Saisissez un montant supérieur à zéro.");return;}
    if(!session?.user?.id)return;
    setSavingExpense(true);
    const {error}=await supabase.from("expenses").insert({courier_id:session.user.id,category:expenseCategory,amount,currency:"MAD",expense_date:new Date().toISOString().slice(0,10),description:expenseDescription.trim()||null,status:"pending"});
    if(error) Alert.alert("Enregistrement impossible",error.message);
    else {setExpenseAmount("");setExpenseDescription("");Alert.alert("Dépense envoyée","Votre dépense est en attente de validation par l'administration.");await loadExpenses();}
    setSavingExpense(false);
  };




  const loadCash=useCallback(async()=>{
    if(!session?.user?.id||role!=="courier")return;
    const {data,error}=await supabase.from("cash_transactions").select("id,transaction_type,amount,payment_method,status,notes,recorded_at,shipment_id").eq("courier_id",session.user.id).order("recorded_at",{ascending:false}).limit(20);
    if(error)Alert.alert("Caisse",error.message);else setCashRows(data??[]);
  },[session,role]);
  const submitRemittance=async()=>{
    const amount=Number(remittanceAmount.replace(",","."));
    if(!Number.isFinite(amount)||amount<=0){Alert.alert("Montant invalide","Saisissez un montant supérieur à zéro.");return;}
    if(!session?.user?.id)return;
    setSavingRemittance(true);
    const {error}=await supabase.from("cash_transactions").insert({courier_id:session.user.id,transaction_type:"remittance",shipment_id:null,amount,currency:"MAD",payment_method:remittanceMethod,status:"pending",notes:remittanceNotes.trim()||null});
    if(error)Alert.alert("Remise impossible",error.message);
    else{setRemittanceAmount("");setRemittanceNotes("");Alert.alert("Remise enregistrée","La remise de fonds a été envoyée à l'administration pour confirmation.");await loadCash();}
    setSavingRemittance(false);
  };

  const openBarcodeScanner=async()=>{
    setScanLocked(false);setScanResult(null);
    if(!cameraPermission?.granted){
      const permission=await requestCameraPermission();
      if(!permission.granted){Alert.alert("Autorisation caméra","Autorisez la caméra pour scanner les codes des colis.");return;}
    }
    setShowScanner(true);
  };
  const handleBarcodeScanned=async({data}:{data:string})=>{
    if(scanLocked)return;
    setScanLocked(true);setShowScanner(false);
    const match=data.toUpperCase().match(/SH-[A-Z0-9]+/);
    const code=(match?.[0]||data.trim()).toUpperCase();
    if(!code){Alert.alert("Code vide","Le code scanné ne contient aucune référence.");return;}
    const {data:row,error}=await supabase.from("shipments")
      .select("id,tracking_code,assigned_courier_id,sender_name,sender_phone,pickup_address,recipient_name,recipient_phone,delivery_address,city,description,cod_amount,delivery_fee,status,created_at")
      .eq("tracking_code",code).eq("assigned_courier_id",session.user.id).maybeSingle();
    if(error){Alert.alert("Recherche impossible",error.message);return;}
    if(!row){Alert.alert("Colis introuvable","Aucun colis attribué à votre compte ne correspond au code "+code+".");return;}
    setScanResult(row as Shipment);
  };
  const searchCustomerShipment=async()=>{
    const code=trackingCode.trim().toUpperCase();
    if(!code){Alert.alert("Référence requise","Saisissez le numéro de suivi de votre colis.");return;}
    if(!session?.user?.id)return;
    setTrackingBusy(true);setTrackingShipment(null);setTrackingEvents([]);
    const {data,error}=await supabase.from("shipments")
      .select("id,tracking_code,assigned_courier_id,sender_name,sender_phone,pickup_address,recipient_name,recipient_phone,delivery_address,city,description,cod_amount,delivery_fee,status,created_at")
      .eq("tracking_code",code).eq("customer_id",session.user.id).maybeSingle();
    if(error){Alert.alert("Suivi impossible",error.message);}
    else if(!data){Alert.alert("Colis introuvable","Vérifiez le numéro. Seuls les colis associés à votre compte client sont consultables.");}
    else{
      setTrackingShipment(data as Shipment);
      const {data:events,error:eventError}=await supabase.from("shipment_events")
        .select("status,note,location_text,created_at").eq("shipment_id",data.id)
        .order("created_at",{ascending:false}).limit(8);
      if(eventError)Alert.alert("Historique",eventError.message);
      else setTrackingEvents(events??[]);
    }
    if(data){
      const {data:returns,error:returnError}=await supabase.from("shipment_returns").select("id,reason,description,status,rejection_reason,requested_at").eq("shipment_id",data.id).order("requested_at",{ascending:false});
      if(returnError)Alert.alert("Demandes de retour",returnError.message);
      else setCustomerReturns(returns??[]);
    }
    setTrackingBusy(false);
  };

  const submitCustomerReturn=async()=>{
    if(!trackingShipment||!session?.user?.id)return;
    const existing=customerReturns.find(item=>!["refunded","rejected"].includes(item.status));
    if(existing){Alert.alert("Demande déjà enregistrée","Une demande de retour est déjà en cours pour ce colis.");return;}
    setReturnBusy(true);
    const {data,error}=await supabase.from("shipment_returns").insert({
      shipment_id:trackingShipment.id,customer_id:session.user.id,reason:returnReason,
      description:returnDescription.trim()||null,status:"requested"
    }).select("id,reason,description,status,rejection_reason,requested_at").single();
    if(error)Alert.alert("Retour impossible",error.message);
    else{setCustomerReturns(rows=>[data,...rows]);setReturnDescription("");Alert.alert("Demande envoyée","Votre demande de retour a été transmise à SheinyDist.");}
    setReturnBusy(false);
  };

  const openDeliveryProof=(shipment:Shipment)=>{
    setProofShipment(shipment);setProofRecipient(shipment.recipient_name??"");setProofNote("");
    setProofPhoto(null);setProofSignature([]);setProofGps(null);setCashCollected(false);
  };
  const takeDeliveryPhoto=async()=>{
    const permission=await ImagePicker.requestCameraPermissionsAsync();
    if(!permission.granted){Alert.alert("Autorisation caméra","Autorisez l'accès à la caméra pour photographier le colis livré.");return;}
    const result=await ImagePicker.launchCameraAsync({mediaTypes:["images"],quality:0.72,allowsEditing:true});
    if(!result.canceled&&result.assets[0]?.uri)setProofPhoto(result.assets[0].uri);
  };
  const captureDeliveryGps=async()=>{
    try{
      const permission=await Location.requestForegroundPermissionsAsync();
      if(!permission.granted){Alert.alert("GPS non autorisé","La livraison pourra être confirmée sans coordonnées GPS.");return;}
      const position=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
      setProofGps({latitude:position.coords.latitude,longitude:position.coords.longitude});
      Alert.alert("Position enregistrée","Les coordonnées GPS seront jointes à la preuve.");
    }catch(e:any){Alert.alert("GPS indisponible",e?.message??"Position non récupérée.");}
  };
  const submitDeliveryProof=async()=>{
    if(!proofShipment||!session?.user?.id)return;
    if(!proofRecipient.trim()){Alert.alert("Destinataire requis","Saisissez le nom de la personne qui reçoit le colis.");return;}
    if(!proofPhoto){Alert.alert("Photo requise","Prenez une photo du colis remis au destinataire.");return;}
    if(proofSignature.length===0){Alert.alert("Signature requise","Demandez au destinataire de signer dans la zone prévue.");return;}
    setProofBusy(true);
    const uid=session.user.id, folder=`${uid}/${proofShipment.id}`, stamp=Date.now();
    try{
      const photoResponse=await fetch(proofPhoto);
      const photoBytes=await photoResponse.arrayBuffer();
      const photoPath=`${folder}/photo-${stamp}.jpg`;
      const photoUpload=await supabase.storage.from("delivery-proofs").upload(photoPath,photoBytes,{contentType:"image/jpeg",upsert:false});
      if(photoUpload.error)throw photoUpload.error;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="280" viewBox="0 0 320 140"><rect width="320" height="140" fill="white"/>${proofSignature.map(path=>`<path d="${path}" fill="none" stroke="#17231d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`).join("")}</svg>`;
      const signaturePath=`${folder}/signature-${stamp}.svg`;
      const signatureUpload=await supabase.storage.from("delivery-proofs").upload(signaturePath,asciiBytes(svg),{contentType:"image/svg+xml",upsert:false});
      if(signatureUpload.error)throw signatureUpload.error;
      const proofInsert=await supabase.from("delivery_proofs").insert({
        shipment_id:proofShipment.id,courier_id:uid,recipient_name:proofRecipient.trim(),
        photo_path:photoPath,signature_path:signaturePath,latitude:proofGps?.latitude??null,
        longitude:proofGps?.longitude??null,note:proofNote.trim()||null
      });
      if(proofInsert.error)throw proofInsert.error;
      const statusUpdate=await supabase.from("shipments").update({status:"delivered"}).eq("id",proofShipment.id).eq("assigned_courier_id",uid).neq("status","delivered").select("id").maybeSingle();
      if(statusUpdate.error)throw statusUpdate.error;
      if(!statusUpdate.data)throw new Error("Le colis n'est plus attribué à votre compte ou a déjà été livré.");
      const eventInsert=await supabase.from("shipment_events").insert({
        shipment_id:proofShipment.id,actor_id:uid,status:"delivered",
        note:`Livré à ${proofRecipient.trim()} — preuve photo et signature enregistrées.${proofNote.trim()?" "+proofNote.trim():""}`,
        location_text:proofGps?`${proofGps.latitude}, ${proofGps.longitude}`:null
      });
      Alert.alert("Livraison confirmée","La photo, la signature et les informations de livraison ont été enregistrées.");      const deliveryStops=courierRouteStops.filter(stop=>stop.shipment_id===proofShipment.id&&stop.stop_type==="delivery"&&stop.status==="pending");
      for(const stop of deliveryStops) await supabase.from("delivery_route_stops").update({status:"completed"}).eq("id",stop.id);
      for(const routeId of [...new Set(deliveryStops.map(stop=>stop.route_id))]){
        const {data:remaining}=await supabase.from("delivery_route_stops").select("status").eq("route_id",routeId);
        if(remaining?.length&&remaining.every((row:any)=>row.status==="completed"||row.status==="skipped"))
          await supabase.from("delivery_routes").update({status:"completed"}).eq("id",routeId);
      }
      setProofShipment(null);await loadShipments();await loadCourierRoutes();
    }catch(e:any){
      Alert.alert("Confirmation impossible",e?.message??"Une erreur est survenue. Vérifiez la connexion avant de réessayer.");
    }finally{setProofBusy(false);}
  };

  const registerDeviceForPush=useCallback(async()=>{
    if(!session?.user?.id)return;
    const projectId=Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if(!projectId){
      console.info("SheinyDist push: configurez le projectId EAS pour activer les alertes téléphone.");
      return;
    }
    try{
      if(Platform.OS==="android"){
        await Notifications.setNotificationChannelAsync("default",{
          name:"Notifications SheinyDist",
          importance:Notifications.AndroidImportance.MAX,
          vibrationPattern:[0,250,250,250],
          lightColor:"#16794b",
        });
      }
      const current=await Notifications.getPermissionsAsync();
      let status=current.status;
      if(status!=="granted"){
        const requested=await Notifications.requestPermissionsAsync();
        status=requested.status;
      }
      if(status!=="granted")return;
      const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
      const {error}=await supabase.from("device_push_tokens").upsert({
        user_id:session.user.id,
        expo_push_token:token,
        platform:Platform.OS==="ios"?"ios":"android",
        updated_at:new Date().toISOString(),
      },{onConflict:"expo_push_token"});
      if(error)throw error;
      setExpoPushToken(token);
    }catch(error:any){
      console.warn("SheinyDist push registration:",error?.message??error);
    }
  },[session]);
  const handleSignOut=async()=>{
    if(session?.user?.id&&expoPushToken){
      await supabase.from("device_push_tokens").delete()
        .eq("user_id",session.user.id).eq("expo_push_token",expoPushToken);
    }
    setExpoPushToken(null);
    await supabase.auth.signOut();
  };

  const loadNotifications=useCallback(async()=>{
    if(!session?.user?.id){setNotifications([]);return;}
    setNotificationsBusy(true);
    const {data,error}=await supabase.from("notifications").select("id,title,body,notification_type,read_at,created_at").order("created_at",{ascending:false}).limit(15);
    if(error)Alert.alert("Notifications",error.message);
    else setNotifications((data??[]) as AppNotification[]);
    setNotificationsBusy(false);
  },[session]);
  const markNotificationRead=async(id:string)=>{
    const now=new Date().toISOString();
    const {error}=await supabase.from("notifications").update({read_at:now}).eq("id",id);
    if(error)Alert.alert("Notification",error.message);
    else setNotifications(rows=>rows.map(row=>row.id===id?{...row,read_at:now}:row));
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session?.user?.id) { setRole("customer"); setShipments([]); return; }
    supabase.from("profiles").select("role,is_active").eq("id", session.user.id).single()
      .then(({ data, error }) => { if(error) Alert.alert("Profil",error.message); if (data) setRole(data.is_active ? data.role : "inactive"); });
  }, [session]);

  const loadShipments=useCallback(async()=>{
    if(!session?.user?.id || role!=="courier") return;
    setRefreshing(true);
    const {data,error}=await supabase.from("shipments").select("id,tracking_code,assigned_courier_id,sender_name,sender_phone,pickup_address,recipient_name,recipient_phone,delivery_address,city,description,cod_amount,delivery_fee,status,created_at").eq("assigned_courier_id",session.user.id).order("created_at",{ascending:false});
    if(error) Alert.alert("Chargement impossible",error.message);
    else setShipments((data??[]) as Shipment[]);
    setRefreshing(false);
  },[session,role]);

  const loadCourierRoutes=useCallback(async()=>{
    if(!session?.user?.id||role!=="courier"){setCourierRoutes([]);setCourierRouteStops([]);return;}
    const {data,error}=await supabase.from("delivery_routes").select("id,name,route_date,status,start_address").eq("courier_id",session.user.id).in("status",["planned","in_progress"]).order("route_date");
    if(error){Alert.alert("Tournées",error.message);return;}
    const rows=(data??[]) as CourierRoute[];setCourierRoutes(rows);
    if(rows.length===0){setCourierRouteStops([]);return;}
    const {data:stopRows,error:stopError}=await supabase.from("delivery_route_stops").select("id,route_id,shipment_id,pickup_request_id,position,stop_type,address,contact_name,contact_phone,status").in("route_id",rows.map(route=>route.id)).order("position");
    if(stopError)Alert.alert("Étapes de tournée",stopError.message);
    else setCourierRouteStops((stopRows??[]) as CourierRouteStop[]);
  },[session,role]);
  const completeRoutePickup=async(stop:CourierRouteStop)=>{
    if(!session?.user?.id)return;
    try{
      if(stop.shipment_id){
        const {data,error}=await supabase.from("shipments").update({status:"picked_up"}).eq("id",stop.shipment_id).eq("assigned_courier_id",session.user.id).select("id").maybeSingle();
        if(error)throw error;
        if(!data)throw new Error("Ce colis n'est plus attribué à votre compte.");
        const event=await supabase.from("shipment_events").insert({shipment_id:stop.shipment_id,actor_id:session.user.id,status:"picked_up",note:"Enlèvement confirmé depuis la tournée mobile."});
        if(event.error)throw event.error;
      }else if(stop.pickup_request_id){
        const {data,error}=await supabase.from("pickup_requests").update({status:"collected",updated_at:new Date().toISOString()}).eq("id",stop.pickup_request_id).select("id").maybeSingle();
        if(error)throw error;
        if(!data)throw new Error("Cette demande de collecte n'est plus affectée à votre tournée.");
      }else throw new Error("Cette étape n'est reliée à aucune collecte.");
      const {data:updatedStop,error:stopError}=await supabase.from("delivery_route_stops").update({status:"completed"}).eq("id",stop.id).select("id").maybeSingle();
      if(stopError)throw stopError;
      if(!updatedStop)throw new Error("L'étape n'a pas pu être actualisée.");
      Alert.alert("Collecte confirmée","L'étape a été marquée comme effectuée.");
      await loadCourierRoutes();await loadShipments();
    }catch(e:any){Alert.alert("Mise à jour impossible",e?.message??"Réessayez.");}
  };
  const openCourierRoute=async(route:CourierRoute)=>{
    const ordered=courierRouteStops.filter(stop=>stop.route_id===route.id).sort((a,b)=>a.position-b.position);
    if(ordered.length===0)return;
    const origin=route.start_address||ordered[0].address;
    const destination=ordered[ordered.length-1].address;
    const middle=ordered.slice(route.start_address?0:1,-1).map(stop=>stop.address);
    const url="https://www.google.com/maps/dir/?api=1&origin="+encodeURIComponent(origin)+"&destination="+encodeURIComponent(destination)+(middle.length?"&waypoints="+encodeURIComponent(middle.join("|")):"")+"&travelmode=driving";
    try{const {error}=await supabase.from("delivery_routes").update({status:"in_progress"}).eq("id",route.id);if(error)Alert.alert("Tournée",error.message);await Linking.openURL(url);}catch(e:any){Alert.alert("Navigation",e?.message??"Impossible d'ouvrir la navigation.");}
  };

  useEffect(()=>{void loadNotifications();},[loadNotifications]);
  useEffect(()=>{void registerDeviceForPush();},[registerDeviceForPush]);
  useEffect(()=>{const sub=Notifications.addNotificationReceivedListener(()=>{void loadNotifications();});return()=>sub.remove();},[loadNotifications]);
  useEffect(()=>{void loadNotifications();},[loadNotifications]);
  useEffect(()=>{void loadShipments();},[loadShipments]);
  useEffect(()=>{void loadCourierRoutes();},[loadCourierRoutes]);
  useEffect(()=>{void loadExpenses();},[loadExpenses]);
  useEffect(()=>{void loadCash();},[loadCash]);

  const login = async () => { const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); if (error) Alert.alert("Connexion impossible", error.message); };
  const signup = async () => { const { error } = await supabase.auth.signUp({ email: email.trim(), password }); if (error) Alert.alert("Inscription impossible", error.message); else Alert.alert("Inscription", "Vérifiez votre e-mail si la confirmation est activée."); };

  const downloadPdf=async(s:Shipment)=>{
    try{
      setPdfBusy(s.id);
      const row=(label:string,value:unknown)=>`<div class="row"><small>${label}</small><strong>${esc(value)}</strong></div>`;
      const html=`<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
      @page{size:58mm 297mm;margin:0}*{box-sizing:border-box}body{width:54mm;margin:0;padding:2mm;font-family:Arial,sans-serif;color:#111;font-size:9px}
      header{text-align:center;border-bottom:1px dashed #555;padding-bottom:7px}.brand{font-size:17px;font-weight:800}.sub{font-size:8px;margin-top:2px}
      .track{text-align:center;font-size:11px;font-weight:bold;margin:8px 0}.title{text-align:center;font-size:12px;font-weight:bold;margin:8px 0}
      h3{font-size:9px;margin:9px 0 4px;border-bottom:1px solid #333;padding-bottom:3px}
      .row{padding:4px 0;border-bottom:1px dotted #bbb;overflow-wrap:anywhere}.row small{display:block;font-size:7px;color:#444;text-transform:uppercase;margin-bottom:2px}.row strong{font-size:9px;line-height:1.3}
      .money{border:1px solid #333;padding:6px;margin-top:8px}.money div{display:flex;justify-content:space-between;padding:3px 0;font-size:8px}
      .sign{margin-top:15px;padding-top:4px;border-top:1px solid #333;height:22mm;font-size:8px;text-align:center}
      footer{text-align:center;border-top:1px dashed #777;padding-top:5px;font-size:7px}
      </style></head><body><header><div class="brand">SheinyDist</div><div class="sub">SERVICE DE LIVRAISON</div></header>
      <div class="title">BON DE LIVRAISON</div><div class="track">N° ${esc(s.tracking_code)}</div>
      ${row("Date",new Date(s.created_at).toLocaleDateString("fr-FR"))}${row("Statut",statuses[s.status]??s.status)}
      <h3>EXPÉDITEUR</h3>${row("Nom",s.sender_name)}${row("Téléphone",s.sender_phone)}${row("Adresse de collecte",s.pickup_address)}
      <h3>DESTINATAIRE</h3>${row("Nom",s.recipient_name)}${row("Téléphone",s.recipient_phone)}${row("Ville",s.city)}${row("Adresse de livraison",s.delivery_address)}${row("Description",s.description)}
      <h3>PAIEMENT</h3><div class="money"><div><span>À encaisser</span><b>${Number(s.cod_amount||0).toFixed(2)} MAD</b></div><div><span>Frais livraison</span><b>${Number(s.delivery_fee||0).toFixed(2)} MAD</b></div></div>
      <div class="sign">Signature expéditeur</div><div class="sign">Signature destinataire</div><footer>Document généré par SheinyDist</footer></body></html>`;
      const result=await Print.printToFileAsync({html,width:164.4,height:841.9});
      if(await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri,{mimeType:"application/pdf",dialogTitle:"Bon de livraison "+s.tracking_code,UTI:"com.adobe.pdf"});
      else Alert.alert("PDF créé", "Le bon PDF a été généré : "+result.uri);
    }catch(e:any){Alert.alert("PDF impossible",e?.message??"Une erreur est survenue.");}
    finally{setPdfBusy(null);}
  };

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color="#16794b" /></View>;
  return <SafeAreaView style={s.page}><StatusBar style="dark" />
    {!session ? <View style={s.card}>
      <Text style={s.brand}>SheinyDist</Text><Text style={s.sub}>Livraison simple. Suivi en toute confiance.</Text>
      <Text style={s.heading}>Connexion</Text>
      <TextInput style={s.input} placeholder="Adresse e-mail" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
      <TextInput style={s.input} placeholder="Mot de passe" secureTextEntry value={password} onChangeText={setPassword} />
      <Pressable style={s.button} onPress={login}><Text style={s.buttonText}>Se connecter</Text></Pressable>
      <Pressable onPress={signup}><Text style={s.link}>Créer un compte client</Text></Pressable>
    </View> : <View style={s.app}>
      <View style={s.top}><View><Text style={s.brandLeft}>SheinyDist</Text><Text style={s.sub}>{role==="courier"?"Espace livreur":role==="customer"?"Espace client":"Application"}</Text></View>
      <Pressable onPress={()=>void handleSignOut()}><Text style={s.link}>Déconnexion</Text></Pressable></View>
      <View style={s.notificationCard}>
        <View style={s.headingRow}><Text style={s.heading}>Notifications ({notifications.filter(item=>!item.read_at).length})</Text><Pressable onPress={()=>void loadNotifications()}><Text style={s.link}>{notificationsBusy?"Actualisation…":"Actualiser"}</Text></Pressable></View>
        {notifications.length===0?<Text style={s.empty}>Aucune notification pour le moment.</Text>:notifications.slice(0,5).map(item=><View key={item.id} style={s.notificationItem}>
          <View style={{flex:1}}><Text style={s.recipient}>{item.title}</Text><Text style={s.detail}>{item.body}</Text><Text style={s.detail}>{new Date(item.created_at).toLocaleString("fr-FR")}</Text></View>
          {!item.read_at&&<Pressable onPress={()=>void markNotificationRead(item.id)}><Text style={s.link}>Lu</Text></Pressable>}
        </View>)}
      </View>
      {role==="inactive" ? <View style={s.card}><Text style={s.heading}>Compte désactivé</Text><Text style={s.info}>Votre accès livreur est temporairement désactivé. Contactez l’administration SheinyDist.</Text><Pressable style={s.button} onPress={()=>supabase.auth.signOut()}><Text style={s.buttonText}>Se déconnecter</Text></Pressable></View> : role==="courier" ? <>
        <View style={s.card}>
          <Text style={s.heading}>Déclarer une dépense</Text>
          <Text style={s.sub}>Chaque demande sera vérifiée par l'administration.</Text>
          <View style={s.categoryWrap}>{expenseCategories.map(([key,label])=><Pressable key={key} style={[s.categoryChip,expenseCategory===key&&s.categoryChipActive]} onPress={()=>setExpenseCategory(key)}><Text style={[s.categoryText,expenseCategory===key&&s.categoryTextActive]}>{label}</Text></Pressable>)}</View>
          <TextInput style={s.input} placeholder="Montant en MAD" keyboardType="decimal-pad" value={expenseAmount} onChangeText={setExpenseAmount}/>
          <TextInput style={s.input} placeholder="Description / précision (facultatif)" value={expenseDescription} onChangeText={setExpenseDescription}/>
          <Pressable style={s.button} disabled={savingExpense} onPress={()=>void submitExpense()}><Text style={s.buttonText}>{savingExpense?"Envoi…":"Envoyer pour validation"}</Text></Pressable>
        </View>
        <View style={s.headingRow}><Text style={s.heading}>Mes dépenses</Text><Pressable onPress={()=>void loadExpenses()}><Text style={s.link}>Actualiser</Text></Pressable></View>
        <ScrollView style={{maxHeight:220}} contentContainerStyle={s.list}>
          {expenseRows.length===0?<Text style={s.empty}>Aucune dépense enregistrée.</Text>:expenseRows.map((expense:any)=><View key={expense.id} style={s.expenseItem}>
            <Text style={s.recipient}>{expenseCategories.find(([key])=>key===expense.category)?.[1]??expense.category} — {Number(expense.amount).toFixed(2)} MAD</Text>
            <Text style={s.detail}>{expense.expense_date} • {expense.status==="pending"?"En attente":expense.status==="approved"?"Approuvée":"Refusée"}</Text>
            {!!expense.description&&<Text style={s.detail}>{expense.description}</Text>}
            {!!expense.rejection_reason&&<Text style={s.expenseRejected}>Motif du refus : {expense.rejection_reason}</Text>}
          </View>)}
        </ScrollView>


        <View style={s.card}>
          <Text style={s.heading}>Remise de fonds</Text>
          <Text style={s.sub}>Déclarez l'argent remis à l'administration. La remise sera confirmée par le responsable.</Text>
          <TextInput style={s.input} placeholder="Montant remis en MAD" keyboardType="decimal-pad" value={remittanceAmount} onChangeText={setRemittanceAmount}/>
          <View style={s.categoryWrap}>
            <Pressable style={[s.categoryChip,remittanceMethod==="cash"&&s.categoryChipActive]} onPress={()=>setRemittanceMethod("cash")}><Text style={[s.categoryText,remittanceMethod==="cash"&&s.categoryTextActive]}>Espèces</Text></Pressable>
            <Pressable style={[s.categoryChip,remittanceMethod==="bank_transfer"&&s.categoryChipActive]} onPress={()=>setRemittanceMethod("bank_transfer")}><Text style={[s.categoryText,remittanceMethod==="bank_transfer"&&s.categoryTextActive]}>Virement</Text></Pressable>
          </View>
          <TextInput style={s.input} placeholder="Référence / remarque (facultatif)" value={remittanceNotes} onChangeText={setRemittanceNotes}/>
          <Pressable style={s.button} disabled={savingRemittance} onPress={()=>void submitRemittance()}><Text style={s.buttonText}>{savingRemittance?"Envoi…":"Déclarer la remise"}</Text></Pressable>
          <View style={s.headingRow}><Text style={s.recipient}>Historique de caisse</Text><Pressable onPress={()=>void loadCash()}><Text style={s.link}>Actualiser</Text></Pressable></View>
          {cashRows.length===0?<Text style={s.empty}>Aucune opération de caisse.</Text>:cashRows.map(row=><View key={row.id} style={s.expenseItem}>
            <Text style={s.recipient}>{row.transaction_type==="collection"?"Encaissement colis":"Remise de fonds"} · {Number(row.amount).toFixed(2)} MAD</Text>
            <Text style={s.detail}>{new Date(row.recorded_at).toLocaleString("fr-FR")} · {row.status==="pending"?"En attente":row.status==="confirmed"?"Confirmé":"Refusé"}</Text>
            {!!row.notes&&<Text style={s.detail}>{row.notes}</Text>}
          </View>)}
        </View>
        <View style={s.headingRow}><Text style={s.heading}>Ma tournée</Text><Pressable onPress={()=>void loadCourierRoutes()}><Text style={s.link}>Actualiser</Text></Pressable></View>
        {courierRoutes.length===0?<Text style={s.empty}>Aucune tournée active ne vous est attribuée.</Text>:courierRoutes.map(route=>{
          const routeStops=courierRouteStops.filter(stop=>stop.route_id===route.id).sort((a,b)=>a.position-b.position);
          return <View key={route.id} style={s.routeCard}>
            <Text style={s.recipient}>{route.name}</Text>
            <Text style={s.detail}>{new Date(route.route_date+"T12:00:00").toLocaleDateString("fr-FR")} · {route.status==="in_progress"?"En cours":"Planifiée"}</Text>
            {routeStops.map(stop=><View key={stop.id} style={s.routeStop}>
              <Text style={s.routeStopTitle}>{stop.position}. {stop.stop_type==="pickup"?"Collecte / enlèvement":"Livraison"} · {stop.contact_name||"Contact"}</Text>
              <Text style={s.detail}>{stop.address}</Text>
              {!!stop.contact_phone&&<Text style={s.detail}>{stop.contact_phone}</Text>}
              <Text style={s.routeStopState}>{stop.status==="completed"?"Terminé":stop.status==="skipped"?"Ignoré":"À faire"}</Text>
              {stop.status==="pending"&&stop.stop_type==="pickup"&&<Pressable style={s.routeAction} onPress={()=>void completeRoutePickup(stop)}><Text style={s.routeActionText}>Confirmer l'enlèvement</Text></Pressable>}
              {stop.status==="pending"&&stop.stop_type==="delivery"&&<Pressable style={s.routeAction} onPress={()=>{const shipment=shipments.find(item=>item.id===stop.shipment_id);if(shipment)openDeliveryProof(shipment);else Alert.alert("Colis introuvable","Actualisez la liste des colis.");}}><Text style={s.routeActionText}>Preuve de livraison</Text></Pressable>}
            </View>)}
            <Pressable style={s.button} onPress={()=>void openCourierRoute(route)}><Text style={s.buttonText}>Ouvrir la navigation</Text></Pressable>
          </View>;
        })}
                <View style={s.headingRow}><Text style={s.heading}>Mes colis</Text><View style={{flexDirection:"row",alignItems:"center"}}><Pressable onPress={()=>void openBarcodeScanner()}><Text style={s.link}>Scanner</Text></Pressable><Pressable onPress={()=>void loadShipments()}><Text style={s.link}>{refreshing?"Actualisation…":"Actualiser"}</Text></Pressable></View></View>
        <ScrollView contentContainerStyle={s.list}>
          {shipments.length===0?<Text style={s.empty}>Aucun colis ne vous est attribué pour le moment.</Text>:shipments.map(item=><View key={item.id} style={s.shipment}>
            <Text style={s.tracking}>{item.tracking_code}</Text><Text style={s.recipient}>{item.recipient_name}</Text>
            <Text style={s.detail}>{item.recipient_phone} • {item.city}</Text><Text style={s.detail}>{item.delivery_address}</Text>
            <Text style={s.status}>{statuses[item.status]??item.status}</Text>
            {item.status!=="delivered"&&item.status!=="returned"&&item.status!=="cancelled"&&<Pressable style={s.button} onPress={()=>openDeliveryProof(item)}>
              <Text style={s.buttonText}>Confirmer la livraison + preuve</Text>
            </Pressable>}
            <Pressable style={s.button} disabled={pdfBusy===item.id} onPress={()=>void downloadPdf(item)}>
              <Text style={s.buttonText}>{pdfBusy===item.id?"Création du PDF…":"Télécharger / partager le bon PDF"}</Text>
            </Pressable>
          </View>)}
        </ScrollView>
      </> : role==="customer" ? <>
        <View style={s.card}>
          <Text style={s.heading}>Suivre mon colis</Text>
          <Text style={s.sub}>Saisissez le numéro de suivi communiqué lors de l'expédition.</Text>
          <TextInput style={s.input} placeholder="Ex. SH-XXXXXXXX" autoCapitalize="characters" value={trackingCode} onChangeText={setTrackingCode}/>
          <Pressable style={s.button} disabled={trackingBusy} onPress={()=>void searchCustomerShipment()}><Text style={s.buttonText}>{trackingBusy?"Recherche…":"Rechercher mon colis"}</Text></Pressable>
        </View>
        {trackingShipment&&<View style={s.shipment}>
          <Text style={s.tracking}>{trackingShipment.tracking_code}</Text>
          <Text style={s.recipient}>{trackingShipment.recipient_name}</Text>
          <Text style={s.detail}>{trackingShipment.city} · {trackingShipment.delivery_address}</Text>
          <Text style={s.status}>Statut actuel : {statuses[trackingShipment.status]??trackingShipment.status}</Text>
          <Text style={s.detail}>Date de création : {new Date(trackingShipment.created_at).toLocaleDateString("fr-FR")}</Text>
          <Text style={s.subheading}>Historique du colis</Text>
          {trackingEvents.length===0?<Text style={s.empty}>Aucun événement enregistré pour le moment.</Text>:trackingEvents.map((event,index)=><View key={index} style={s.expenseItem}>
            <Text style={s.recipient}>{statuses[event.status]??event.status}</Text>
            <Text style={s.detail}>{new Date(event.created_at).toLocaleString("fr-FR")}</Text>
            {!!event.note&&<Text style={s.detail}>{event.note}</Text>}
          </View>)}
          <Text style={s.subheading}>Mes demandes de retour</Text>
          {customerReturns.length===0?<Text style={s.detail}>Aucune demande de retour pour ce colis.</Text>:customerReturns.map(item=><View key={item.id} style={s.expenseItem}>
            <Text style={s.recipient}>{({damaged:"Produit endommagé",wrong_item:"Mauvais produit",missing_item:"Article manquant",expired:"Produit expiré",not_as_described:"Non conforme",customer_error:"Erreur de commande",changed_mind:"Changement d'avis",product_reaction:"Réaction / problème produit",other:"Autre"} as Record<string,string>)[item.reason]??item.reason}</Text>
            <Text style={s.status}>{({requested:"Demandé",accepted:"Accepté",pickup_scheduled:"Enlèvement programmé",picked_up:"Récupéré",received:"Reçu à l'entrepôt",inspected:"Inspecté",refunded:"Remboursé",rejected:"Refusé"} as Record<string,string>)[item.status]??item.status}</Text>
            {!!item.rejection_reason&&<Text style={s.expenseRejected}>Motif du refus : {item.rejection_reason}</Text>}
          </View>)}
          {["delivered","delivery_failed","returned"].includes(trackingShipment.status)&&!customerReturns.some(item=>!["refunded","rejected"].includes(item.status))&&<>
            <Text style={s.fieldLabel}>Motif du retour</Text>
            <View style={s.categoryWrap}>
              {([["damaged","Endommagé"],["wrong_item","Mauvais produit"],["missing_item","Manquant"],["expired","Expiré"],["not_as_described","Non conforme"],["customer_error","Erreur commande"],["changed_mind","Changement d'avis"],["product_reaction","Réaction produit"],["other","Autre"]] as string[][]).map(([value,label])=><Pressable key={value} style={[s.categoryChip,returnReason===value&&s.categoryChipActive]} onPress={()=>setReturnReason(value)}><Text style={[s.categoryText,returnReason===value&&s.categoryTextActive]}>{label}</Text></Pressable>)}
            </View>
            <Text style={s.fieldLabel}>Précisions (facultatif)</Text>
            <TextInput style={[s.input,{minHeight:72,textAlignVertical:"top"}]} multiline value={returnDescription} onChangeText={setReturnDescription} placeholder="Décrivez le problème rencontré."/>
            <Pressable style={s.button} disabled={returnBusy} onPress={()=>void submitCustomerReturn()}><Text style={s.buttonText}>{returnBusy?"Envoi…":"Demander un retour"}</Text></Pressable>
          </>}
          
        </View>}
      </> : <View style={s.card}><Text style={s.heading}>Accès non disponible</Text><Text style={s.info}>Ce compte ne dispose pas d'un rôle autorisé pour cet espace.</Text></View>}
    </View>}

      {showScanner&&<View style={s.scannerOverlay}>
        <View style={s.scannerHeader}><Text style={s.scannerTitle}>Scanner un colis</Text><Pressable onPress={()=>setShowScanner(false)}><Text style={s.scannerClose}>Fermer</Text></Pressable></View>
        <Text style={s.scannerInstruction}>Placez le code-barres ou le QR code dans le cadre.</Text>
        <CameraView style={s.scannerCamera} facing="back" onBarcodeScanned={scanLocked?undefined:handleBarcodeScanned}
          barcodeScannerSettings={{barcodeTypes:["qr","code128","code39","ean13","ean8","upc_a","upc_e","itf14","pdf417"]}}/>
        <Text style={s.scannerInstruction}>Le colis doit être attribué à votre compte livreur.</Text>
      </View>}
      {scanResult&&<View style={s.modalOverlay}>
        <View style={s.proofModal}>
          <Text style={s.heading}>Colis reconnu</Text>
          <Text style={s.tracking}>{scanResult.tracking_code}</Text>
          <Text style={s.recipient}>{scanResult.recipient_name}</Text>
          <Text style={s.detail}>{scanResult.recipient_phone} • {scanResult.city}</Text>
          <Text style={s.detail}>{scanResult.delivery_address}</Text>
          <Text style={s.status}>Statut : {statuses[scanResult.status]??scanResult.status}</Text>
          <Text style={s.detail}>Montant à encaisser : {Number(scanResult.cod_amount||0).toFixed(2)} MAD</Text>
          <Text style={s.info}>Le scan identifie le colis sans modifier son statut. Les changements de statut restent liés à une opération réelle de collecte ou de livraison.</Text>
          {scanResult.status==="out_for_delivery"&&<Pressable style={s.button} onPress={()=>{const item=scanResult;setScanResult(null);openDeliveryProof(item);}}><Text style={s.buttonText}>Ouvrir la preuve de livraison</Text></Pressable>}
          <Pressable style={s.secondaryButton} onPress={()=>{setScanResult(null);void openBarcodeScanner();}}><Text style={s.secondaryButtonText}>Scanner un autre colis</Text></Pressable>
          <Pressable style={s.cancelButton} onPress={()=>setScanResult(null)}><Text style={s.link}>Fermer</Text></Pressable>
        </View>
      </View>}
      {proofShipment&&<View style={s.modalOverlay}>
        <ScrollView style={s.proofModal} contentContainerStyle={{gap:10}}>
          <Text style={s.heading}>Preuve de livraison</Text>
          <Text style={s.detail}>Colis {proofShipment.tracking_code}</Text>
          <Text style={s.fieldLabel}>Nom de la personne qui reçoit *</Text>
          <TextInput style={s.input} value={proofRecipient} onChangeText={setProofRecipient} placeholder="Nom complet du destinataire"/>
          <Text style={s.fieldLabel}>Photo du colis remis *</Text>
          {proofPhoto?<Image source={{uri:proofPhoto}} style={s.proofImage}/>:<Text style={s.info}>Aucune photo prise pour le moment.</Text>}
          <Pressable style={s.secondaryButton} onPress={()=>void takeDeliveryPhoto()}><Text style={s.secondaryButtonText}>{proofPhoto?"Reprendre la photo":"Ouvrir la caméra"}</Text></Pressable>
          {Number(proofShipment.cod_amount)>0&&<Pressable style={s.cashToggle} onPress={()=>setCashCollected(value=>!value)}><Text style={s.cashToggleText}>{cashCollected?"☑":"☐"} J'ai encaissé le paiement à la livraison ({Number(proofShipment.cod_amount).toFixed(2)} MAD)</Text></Pressable>}
          <Text style={s.fieldLabel}>Signature du destinataire *</Text>
          <SignaturePad paths={proofSignature} onChange={setProofSignature}/>
          <Pressable onPress={()=>setProofSignature([])}><Text style={s.link}>Effacer la signature</Text></Pressable>
          <Text style={s.fieldLabel}>Position GPS</Text>
          <Pressable style={s.secondaryButton} onPress={()=>void captureDeliveryGps()}><Text style={s.secondaryButtonText}>{proofGps?"Position GPS enregistrée":"Enregistrer ma position GPS"}</Text></Pressable>
          {proofGps&&<Text style={s.detail}>{proofGps.latitude.toFixed(6)}, {proofGps.longitude.toFixed(6)}</Text>}
          <Text style={s.fieldLabel}>Remarque (facultatif)</Text>
          <TextInput style={[s.input,{minHeight:72,textAlignVertical:"top"}]} multiline value={proofNote} onChangeText={setProofNote} placeholder="Ex. remis en main propre"/>
          <Pressable style={s.button} disabled={proofBusy} onPress={()=>void submitDeliveryProof()}><Text style={s.buttonText}>{proofBusy?"Enregistrement…":"Confirmer la livraison"}</Text></Pressable>
          <Pressable style={s.cancelButton} disabled={proofBusy} onPress={()=>setProofShipment(null)}><Text style={s.link}>Annuler</Text></Pressable>
        </ScrollView>
      </View>}
  </SafeAreaView>;
}
const s = StyleSheet.create({
 page:{flex:1,backgroundColor:"#f3f7f4",padding:18},center:{flex:1,justifyContent:"center",alignItems:"center"},
 card:{backgroundColor:"#fff",padding:24,borderRadius:18,gap:14,marginTop:40},
 notificationCard:{backgroundColor:"#fff",padding:14,borderRadius:14,marginTop:12,gap:8},
 notificationItem:{flexDirection:"row",alignItems:"center",gap:8,borderTopWidth:1,borderTopColor:"#edf1ee",paddingVertical:9},app:{flex:1},top:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:10},
 brand:{fontSize:30,fontWeight:"800",color:"#16794b",textAlign:"center"},brandLeft:{fontSize:26,fontWeight:"800",color:"#16794b"},
 sub:{color:"#647568"},heading:{fontSize:21,fontWeight:"700",color:"#17231d"},headingRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:14},
 input:{borderWidth:1,borderColor:"#d7e2da",borderRadius:10,padding:13},button:{backgroundColor:"#16794b",padding:14,borderRadius:10,alignItems:"center",marginTop:10},
 buttonText:{color:"#fff",fontWeight:"700",textAlign:"center"},link:{color:"#16794b",fontWeight:"700",padding:8},info:{color:"#475569",lineHeight:21},
 list:{gap:12,paddingBottom:30},shipment:{backgroundColor:"#fff",padding:16,borderRadius:14,gap:6},tracking:{fontSize:12,fontWeight:"800",color:"#16794b"},
 recipient:{fontSize:17,fontWeight:"700",color:"#17231d"},detail:{fontSize:13,color:"#475569"},status:{fontSize:12,fontWeight:"700",color:"#16794b",marginTop:4},
 categoryWrap:{flexDirection:"row",flexWrap:"wrap",gap:7},categoryChip:{borderWidth:1,borderColor:"#d7e2da",borderRadius:18,paddingVertical:7,paddingHorizontal:10},categoryChipActive:{backgroundColor:"#e8f6ed",borderColor:"#16794b"},categoryText:{fontSize:12,color:"#475569",fontWeight:"600"},categoryTextActive:{color:"#16794b"},expenseItem:{backgroundColor:"#fff",padding:13,borderRadius:12,gap:4},expenseRejected:{fontSize:12,color:"#b42318"},
 cashToggle:{backgroundColor:"#f3f7f4",borderRadius:10,padding:12,marginTop:5},
 cashToggleText:{color:"#17231d",fontSize:13,fontWeight:"700"},
 routeAction:{alignSelf:"flex-start",borderWidth:1,borderColor:"#16794b",borderRadius:8,paddingVertical:7,paddingHorizontal:10,marginTop:5},
 routeActionText:{color:"#16794b",fontSize:12,fontWeight:"700"},
 subheading:{fontSize:15,fontWeight:"700",color:"#17231d"},
 remittanceRow:{flexDirection:"row",alignItems:"center",gap:8,borderTopWidth:1,borderTopColor:"#edf1ee",paddingVertical:10},
 routeCard:{backgroundColor:"#fff",padding:16,borderRadius:14,gap:10,marginBottom:12},
 routeHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},
 routeTitle:{fontSize:17,fontWeight:"800",color:"#17231d"},
 routeStatus:{fontSize:11,fontWeight:"700",color:"#16794b",backgroundColor:"#e8f6ed",paddingVertical:5,paddingHorizontal:8,borderRadius:14},
 routeStop:{flexDirection:"row",alignItems:"center",gap:9,borderTopWidth:1,borderTopColor:"#edf1ee",paddingVertical:10},
 routeStopNumber:{width:25,height:25,borderRadius:13,backgroundColor:"#e8f6ed",alignItems:"center",justifyContent:"center"},
 routeStopNumberText:{fontSize:12,fontWeight:"800",color:"#16794b"},
 routeStopTitle:{fontSize:13,fontWeight:"700",color:"#17231d"},
 routeStopState:{fontSize:11,color:"#805b12",fontWeight:"700"},
 routeStopDone:{color:"#16794b"},
 signaturePad:{height:140,borderWidth:1,borderColor:"#aab8ad",borderRadius:10,backgroundColor:"#fff",overflow:"hidden",justifyContent:"center"},
 signatureHint:{position:"absolute",alignSelf:"center",color:"#94a39a"},
 modalOverlay:{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"rgba(0,0,0,0.48)",justifyContent:"center",padding:10,zIndex:10},
 scannerOverlay:{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"#101c16",padding:18,zIndex:30,justifyContent:"center",gap:16},
 scannerHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},
 scannerTitle:{color:"#fff",fontSize:22,fontWeight:"800"},
 scannerClose:{color:"#bde8ca",fontWeight:"700",padding:10},
 scannerInstruction:{color:"#e1eee5",fontSize:14,textAlign:"center",lineHeight:20},
 scannerCamera:{width:"100%",height:420,borderRadius:16,overflow:"hidden"},

 proofModal:{maxHeight:"95%",backgroundColor:"#fff",borderRadius:18,padding:18},
 fieldLabel:{fontSize:13,fontWeight:"700",color:"#34463a",marginTop:4},
 proofImage:{width:"100%",height:190,borderRadius:12,resizeMode:"cover"},
 secondaryButton:{borderWidth:1,borderColor:"#16794b",padding:12,borderRadius:10,alignItems:"center"},
 secondaryButtonText:{color:"#16794b",fontWeight:"700"},
 cancelButton:{alignItems:"center",padding:8},
 empty:{color:"#647568",textAlign:"center",padding:30}
});
