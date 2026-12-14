import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, PanResponder, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { supabase } from "./src/lib/supabase";

type Shipment = {
  id: string; tracking_code: string; assigned_courier_id: string | null;
  sender_name: string; sender_phone: string; pickup_address: string;
  recipient_name: string; recipient_phone: string; delivery_address: string;
  city: string; description: string | null; cod_amount: number;
  delivery_fee: number; status: string; created_at: string;
};
const statuses: Record<string,string> = {
  created:"Créé", pickup_scheduled:"Collecte programmée", picked_up:"Enlevé",
  at_depot:"Au dépôt", out_for_delivery:"En livraison", delivered:"Livré",
  delivery_failed:"Échec de livraison", returned:"Retourné", cancelled:"Annulé"
};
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
function base64Ascii(input: string) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let i=0; i<input.length; i+=3) {
    const a=input.charCodeAt(i), hasB=i+1<input.length, hasC=i+2<input.length;
    const b=hasB?input.charCodeAt(i+1):0, c=hasC?input.charCodeAt(i+2):0;
    output += chars[a>>2] + chars[((a&3)<<4)|(b>>4)] + (hasB?chars[((b&15)<<2)|(c>>6)]:"=") + (hasC?chars[c&63]:"=");
  }
  return output;
}

export default function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<any>(null);
  const [role, setRole] = useState("customer");
  const [loading, setLoading] = useState(true);
  const [shipments,setShipments]=useState<Shipment[]>([]);
  const [refreshing,setRefreshing]=useState(false);
  const [pdfBusy,setPdfBusy]=useState<string|null>(null);
  const [expenseAmount,setExpenseAmount]=useState("");
  const [expenseCategory,setExpenseCategory]=useState("fuel");
  const [expenseDescription,setExpenseDescription]=useState("");
  const [expenseRows,setExpenseRows]=useState<any[]>([]);
  const [savingExpense,setSavingExpense]=useState(false);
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



  const openDeliveryProof=(shipment:Shipment)=>{
    setProofShipment(shipment);setProofRecipient(shipment.recipient_name??"");setProofNote("");
    setProofPhoto(null);setProofSignature([]);setProofGps(null);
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
      const signatureUpload=await supabase.storage.from("delivery-proofs").upload(signaturePath,base64Ascii(svg),{contentType:"image/svg+xml",upsert:false});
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
      if(eventInsert.error)throw eventInsert.error;
      Alert.alert("Livraison confirmée","La photo, la signature et les informations de livraison ont été enregistrées.");
      setProofShipment(null);await loadShipments();
    }catch(e:any){
      Alert.alert("Confirmation impossible",e?.message??"Une erreur est survenue. Vérifiez la connexion avant de réessayer.");
    }finally{setProofBusy(false);}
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
  useEffect(()=>{void loadShipments();},[loadShipments]);
  useEffect(()=>{void loadExpenses();},[loadExpenses]);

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
      <View style={s.top}><View><Text style={s.brandLeft}>SheinyDist</Text><Text style={s.sub}>Espace livreur</Text></View>
      <Pressable onPress={()=>supabase.auth.signOut()}><Text style={s.link}>Déconnexion</Text></Pressable></View>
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
        <View style={s.headingRow}><Text style={s.heading}>Mes colis</Text><Pressable onPress={()=>void loadShipments()}><Text style={s.link}>{refreshing?"Actualisation…":"Actualiser"}</Text></Pressable></View>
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
      </> : <View style={s.card}><Text style={s.heading}>Espace livreur</Text><Text style={s.info}>Ce compte n'a pas le rôle livreur. Connectez-vous avec un compte livreur pour voir les colis attribués.</Text></View>}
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
 card:{backgroundColor:"#fff",padding:24,borderRadius:18,gap:14,marginTop:40},app:{flex:1},top:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:10},
 brand:{fontSize:30,fontWeight:"800",color:"#16794b",textAlign:"center"},brandLeft:{fontSize:26,fontWeight:"800",color:"#16794b"},
 sub:{color:"#647568"},heading:{fontSize:21,fontWeight:"700",color:"#17231d"},headingRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:14},
 input:{borderWidth:1,borderColor:"#d7e2da",borderRadius:10,padding:13},button:{backgroundColor:"#16794b",padding:14,borderRadius:10,alignItems:"center",marginTop:10},
 buttonText:{color:"#fff",fontWeight:"700",textAlign:"center"},link:{color:"#16794b",fontWeight:"700",padding:8},info:{color:"#475569",lineHeight:21},
 list:{gap:12,paddingBottom:30},shipment:{backgroundColor:"#fff",padding:16,borderRadius:14,gap:6},tracking:{fontSize:12,fontWeight:"800",color:"#16794b"},
 recipient:{fontSize:17,fontWeight:"700",color:"#17231d"},detail:{fontSize:13,color:"#475569"},status:{fontSize:12,fontWeight:"700",color:"#16794b",marginTop:4},
 categoryWrap:{flexDirection:"row",flexWrap:"wrap",gap:7},categoryChip:{borderWidth:1,borderColor:"#d7e2da",borderRadius:18,paddingVertical:7,paddingHorizontal:10},categoryChipActive:{backgroundColor:"#e8f6ed",borderColor:"#16794b"},categoryText:{fontSize:12,color:"#475569",fontWeight:"600"},categoryTextActive:{color:"#16794b"},expenseItem:{backgroundColor:"#fff",padding:13,borderRadius:12,gap:4},expenseRejected:{fontSize:12,color:"#b42318"},
 signaturePad:{height:140,borderWidth:1,borderColor:"#aab8ad",borderRadius:10,backgroundColor:"#fff",overflow:"hidden",justifyContent:"center"},
 signatureHint:{position:"absolute",alignSelf:"center",color:"#94a39a"},
 modalOverlay:{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"rgba(0,0,0,0.48)",justifyContent:"center",padding:10,zIndex:10},
 proofModal:{maxHeight:"95%",backgroundColor:"#fff",borderRadius:18,padding:18},
 fieldLabel:{fontSize:13,fontWeight:"700",color:"#34463a",marginTop:4},
 proofImage:{width:"100%",height:190,borderRadius:12,resizeMode:"cover"},
 secondaryButton:{borderWidth:1,borderColor:"#16794b",padding:12,borderRadius:10,alignItems:"center"},
 secondaryButtonText:{color:"#16794b",fontWeight:"700"},
 cancelButton:{alignItems:"center",padding:8},
 empty:{color:"#647568",textAlign:"center",padding:30}
});
