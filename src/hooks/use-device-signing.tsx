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

  // Nível de garantia da sessão (aal1/aal2). Registrar QUALQUER chave de
  // assinatura exige AAL2 (RLS) — sem 2FA, o auto-registro no create falha.
  const aal = useQuery({
    queryKey: ["session-aal"],
    queryFn: async (): Promise<"aal1" | "aal2"> => {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      return data?.currentLevel === "aal2" ? "aal2" : "aal1";
    },
  });

  const supportedVal = supported.data; // undefined enquanto carrega
  const statusVal = status.data;
  const aalVal = aal.data;

  // Assinaria com chave não confiável (revogada/comprometida) → badge vermelha.
  const wouldSignUntrusted =
    supportedVal !== false && (statusVal === "revoked" || statusVal === "compromised");

  // Dispositivo consegue assinar (Ed25519 ok) mas ainda não tem chave registrada
  // e a sessão não é AAL2 → o auto-registro no create falha. Precisa subir p/ 2FA.
  const needsStepUp = supportedVal !== false && statusVal === "unregistered" && aalVal === "aal1";
  const canSignTrusted =
    supportedVal !== false &&
    (statusVal === "trusted" || (statusVal === "unregistered" && aalVal === "aal2"));

  return {
    supported: supportedVal,
    status: statusVal,
    aal: aalVal,
    noSupport: supportedVal === false,
    wouldSignUntrusted,
    needsStepUp,
    // Uma sessão AAL2 consegue registrar a chave no próprio fluxo de criação,
    // sem exigir acesso à seção técnica de chaves.
    canSignTrusted,
    // Dispositivo não consegue produzir assinatura CONFIÁVEL agora.
    // (unregistered ainda pode virar trusted no create via auto-registro.)
    isTrusted: statusVal === "trusted",
  };
}
