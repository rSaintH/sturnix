# Assinatura de prompt (anti-adulteração / anti-servidor-comprometido)

Camada de defesa em profundidade sobre `require_pr`. Garante que o agente executa
**exatamente** o prompt que o autor assinou, mesmo se o servidor/DB for comprometido.
Não substitui a revisão humana do PR — complementa (vale mais em fluxo autônomo).

## Princípio

- Privada **nunca sai do navegador** do autor (WebCrypto, não-extraível, IndexedDB).
- Servidor é armazém burro (guarda prompt + assinatura; nunca vê a privada).
- Confiança final = **pin da pública no repo** (`.workaegis/trusted-keys.json`, commitado,
  revisado por PR). O CLI verifica contra o pin, **não** contra o servidor ao vivo.
- Verificação no **CLI, no claim** (código). Falhou → não imprime o prompt; agente não vê.
- Trocar/adicionar pública ligada à conta → exige **2FA** (AAL2), via RLS.

## Chaves

| Chave | Onde | Algoritmo |
| --- | --- | --- |
| Privada | IndexedDB (CryptoKey não-extraível) | Ed25519 |
| Pública | (1) `user_signing_keys` no servidor; (2) `.workaegis/trusted-keys.json` no repo | Ed25519 (SPKI base64) |

Uma chave **por dispositivo/navegador**. A conta tem um conjunto de públicas autorizadas.

## Payload canônico (o que é assinado)

```
JSON.stringify(["workaegis-task-v1", org_id, system_id, title, nonce, prompt])
```

Assina os bytes UTF-8. `nonce` = uuid do cliente (vira `sig_nonce` na task). Amarra a
assinatura ao (org, sistema, título, prompt) — servidor comprometido não move a
assinatura pra outro prompt/sistema.

## Fluxos

1. **Enrollment (1ª vez no site):** navegador gera par → privada no IndexedDB → insere a
   pública em `user_signing_keys` (RLS: 1ª chave livre; trocar/adicionar exige AAL2).
2. **Criar task (site):** assina o payload → insere `prompt_sig`, `signer_key_id`, `sig_nonce`.
3. **Sync (dev):** `workaegis keys sync` → escreve `.workaegis/trusted-keys.json` → commit (PR).
4. **Claim (CLI):** pega prompt+assinatura+key_id → acha a pública fixada → verifica →
   falha OU system exige assinado e task sem assinatura → recusa, não imprime prompt.
5. **Rotação/revogação:** exige AAL2 (MFA do Supabase) → re-sync + commit.

## Schema

- `user_signing_keys(key_id pk, user_id, public_key, created_at, revoked_at)` + RLS AAL2.
- `tasks`: `prompt_sig`, `signer_key_id`, `sig_nonce`.
- `systems`: `require_signed_task boolean default false`.

## Enforcement

| Camada | Tipo | Protege contra |
| --- | --- | --- |
| Verificação no `claim` (CLI) | Hard | Executar prompt adulterado |
| Pin no repo (PR) | Hard | Servidor comprometido |
| AAL2 na troca de pública (RLS) | Hard | Conta comprometida |
| `require_pr` + review do diff | Hard | Código ruim subir |

## Limites (não para)

Autor malicioso (tem chave), injeção indireta (anexo/repo), máquina do autor comprometida.
Assinatura é integridade + autenticidade, não intenção.

## Dependências

- MFA (TOTP) habilitado no Supabase Auth para rotação (AAL2). 1ª chave não exige.
- Ed25519 no WebCrypto (navegadores modernos) e no `crypto` do Node (CLI zero-dep).
