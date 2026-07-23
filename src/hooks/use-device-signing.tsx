import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase-browser";
import { ed25519Supported, getSigningKeyInfo } from "@/lib/signing";

// Estado da chave de assinatura DESTE dispositivo (chave do próprio usuário — a
// RLS permite ler). Usado para bloquear a criação de task quando a assinatura
// sairia não confiável (chave revogada/comprometida = badge vermelha).
export type DeviceKeyStatus = "trusted" | "revoked" | "compromised" | "unregistered";

export function useDeviceSigning() {
  const supported = useQuery({
    queryKey: ["ed25519-supported"],
    queryFn: () => ed25519Supported(),
  });

  const status = useQuery({
    queryKey: ["device-key-status"],
    queryFn: async (): Promise<DeviceKeyStatus> => {
      const info = await getSigningKeyInfo();
      const { data } = await supabase
        .from("user_signing_keys")
        .select("revoked_at, compromised_at")
        .eq("key_id", info.keyId)
        .maybeSingle();
      if (!data) return "unregistered";
      if (data.compromised_at) return "compromised";
      if (data.revoked_at) return "revoked";
      return "trusted";
    },
  });

  const supportedVal = supported.data; // undefined enquanto carrega
  const statusVal = status.data;

  // Assinaria com chave não confiável (revogada/comprometida) → badge vermelha.
  const wouldSignUntrusted =
    supportedVal !== false && (statusVal === "revoked" || statusVal === "compromised");

  return {
    supported: supportedVal,
    status: statusVal,
    noSupport: supportedVal === false,
    wouldSignUntrusted,
    // Dispositivo não consegue produzir assinatura CONFIÁVEL agora.
    // (unregistered ainda pode virar trusted no create via auto-registro.)
    isTrusted: statusVal === "trusted",
  };
}
