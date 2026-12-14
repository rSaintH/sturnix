export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      api_keys: {
        Row: {
          created_at: string;
          id: string;
          key_hash: string;
          key_prefix: string;
          last_used_at: string | null;
          name: string;
          org_id: string;
          revoked: boolean;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          key_hash: string;
          key_prefix: string;
          last_used_at?: string | null;
          name: string;
          org_id: string;
          revoked?: boolean;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          key_hash?: string;
          key_prefix?: string;
          last_used_at?: string | null;
          name?: string;
          org_id?: string;
          revoked?: boolean;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "api_keys_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      github_app: {
        Row: {
          app_id: number | null;
          created_at: string;
          html_url: string | null;
          id: number;
          org: string | null;
          site_origin: string | null;
          slug: string | null;
        };
        Insert: {
          app_id?: number | null;
          created_at?: string;
          html_url?: string | null;
          id?: number;
          org?: string | null;
          site_origin?: string | null;
          slug?: string | null;
        };
        Update: {
          app_id?: number | null;
          created_at?: string;
          html_url?: string | null;
          id?: number;
          org?: string | null;
          site_origin?: string | null;
          slug?: string | null;
        };
        Relationships: [];
      };
      github_app_secrets: {
        Row: {
          client_id: string | null;
          client_secret: string | null;
          created_at: string;
          id: number;
          pem: string;
          webhook_secret: string;
        };
        Insert: {
          client_id?: string | null;
          client_secret?: string | null;
          created_at?: string;
          id?: number;
          pem: string;
          webhook_secret: string;
        };
        Update: {
          client_id?: string | null;
          client_secret?: string | null;
          created_at?: string;
          id?: number;
          pem?: string;
          webhook_secret?: string;
        };
        Relationships: [];
      };
      github_installations: {
        Row: {
          account_login: string | null;
          account_type: "Organization" | "User" | null;
          id: string;
          installation_id: number;
          installed_at: string;
          org_id: string;
        };
        Insert: {
          account_login?: string | null;
          account_type?: "Organization" | "User" | null;
          id?: string;
          installation_id: number;
          installed_at?: string;
          org_id: string;
        };
        Update: {
          account_login?: string | null;
          account_type?: "Organization" | "User" | null;
          id?: string;
          installation_id?: number;
          installed_at?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "github_installations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      org_invites: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string | null;
          expires_at: string;
          id: string;
          invited_by: string | null;
          kind: string;
          org_id: string;
          role: string;
          token_hash: string | null;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          kind: string;
          org_id: string;
          role?: string;
          token_hash?: string | null;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          kind?: string;
          org_id?: string;
          role?: string;
          token_hash?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "org_invites_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      org_members: {
        Row: {
          auto_approve_tasks: boolean;
          created_at: string;
          org_id: string;
          role: string;
          user_id: string;
        };
        Insert: {
          auto_approve_tasks?: boolean;
          created_at?: string;
          org_id: string;
          role?: string;
          user_id: string;
        };
        Update: {
          auto_approve_tasks?: boolean;
          created_at?: string;
          org_id?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_members_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      org_domains: {
        Row: {
          auto_join: boolean;
          auto_join_role: string;
          challenge_email: string | null;
          challenge_expires_at: string | null;
          challenge_sent_at: string | null;
          created_at: string;
          created_by: string | null;
          domain: string;
          id: string;
          org_id: string;
          verified_at: string | null;
          verified_email: string | null;
        };
        Insert: { domain: string; org_id: string };
        Update: { auto_join?: boolean; auto_join_role?: string };
        Relationships: [
          {
            foreignKeyName: "org_domains_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      org_member_blocks: {
        Row: { blocked_by: string | null; created_at: string; org_id: string; user_id: string };
        Insert: {
          blocked_by?: string | null;
          created_at?: string;
          org_id: string;
          user_id: string;
        };
        Update: {
          blocked_by?: string | null;
          created_at?: string;
          org_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_member_blocks_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      orgs: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          slug: string;
          trusted_keys_sync_mode: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          slug: string;
          trusted_keys_sync_mode?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          slug?: string;
          trusted_keys_sync_mode?: string;
        };
        Relationships: [];
      };
      user_signing_keys: {
        Row: {
          compromised_at: string | null;
          created_at: string;
          distrust_pr_opened_at: string | null;
          key_id: string;
          label: string | null;
          public_key: string;
          revoked_at: string | null;
          user_id: string;
        };
        Insert: {
          compromised_at?: string | null;
          created_at?: string;
          distrust_pr_opened_at?: string | null;
          key_id: string;
          label?: string | null;
          public_key: string;
          revoked_at?: string | null;
          user_id: string;
        };
        Update: {
          compromised_at?: string | null;
          created_at?: string;
          distrust_pr_opened_at?: string | null;
          key_id?: string;
          label?: string | null;
          public_key?: string;
          revoked_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      systems: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          org_id: string;
          repo: string | null;
          require_pr: boolean;
          require_signed_task: boolean;
          slug: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          org_id: string;
          repo?: string | null;
          require_pr?: boolean;
          require_signed_task?: boolean;
          slug: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          repo?: string | null;
          require_pr?: boolean;
          require_signed_task?: boolean;
          slug?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "systems_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
        ];
      };
      system_deployments: {
        Row: {
          commit_sha: string | null;
          deployed_at: string;
          description: string | null;
          environment: string | null;
          environment_url: string | null;
          git_ref: string | null;
          github_deployment_id: string;
          github_status_id: string | null;
          id: string;
          log_url: string | null;
          org_id: string;
          provider: string;
          state: string;
          synced_at: string;
          system_id: string;
          updated_at: string;
        };
        Insert: {
          commit_sha?: string | null;
          deployed_at: string;
          description?: string | null;
          environment?: string | null;
          environment_url?: string | null;
          git_ref?: string | null;
          github_deployment_id: string;
          github_status_id?: string | null;
          id?: string;
          log_url?: string | null;
          org_id: string;
          provider?: string;
          state: string;
          synced_at?: string;
          system_id: string;
          updated_at: string;
        };
        Update: {
          commit_sha?: string | null;
          deployed_at?: string;
          description?: string | null;
          environment?: string | null;
          environment_url?: string | null;
          git_ref?: string | null;
          github_deployment_id?: string;
          github_status_id?: string | null;
          id?: string;
          log_url?: string | null;
          org_id?: string;
          provider?: string;
          state?: string;
          synced_at?: string;
          system_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "system_deployments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "system_deployments_system_id_fkey";
            columns: ["system_id"];
            isOneToOne: false;
            referencedRelation: "systems";
            referencedColumns: ["id"];
          },
        ];
      };
      system_triggers: {
        Row: {
          created_at: string;
          created_by: string;
          enabled: boolean;
          environments: string[] | null;
          id: string;
          kind: string;
          org_id: string;
          priority: number;
          prompt_template: string;
          requires_approval: boolean;
          system_id: string;
          title_template: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          enabled?: boolean;
          environments?: string[] | null;
          id?: string;
          kind: string;
          org_id: string;
          priority?: number;
          prompt_template: string;
          requires_approval?: boolean;
          system_id: string;
          title_template: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          enabled?: boolean;
          environments?: string[] | null;
          id?: string;
          kind?: string;
          org_id?: string;
          priority?: number;
          prompt_template?: string;
          requires_approval?: boolean;
          system_id?: string;
          title_template?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "system_triggers_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "system_triggers_system_id_fkey";
            columns: ["system_id"];
            isOneToOne: false;
            referencedRelation: "systems";
            referencedColumns: ["id"];
          },
        ];
      };
      trigger_firings: {
        Row: {
          created_at: string;
          dedupe_key: string;
          detail: Json | null;
          id: string;
          org_id: string;
          reason: string | null;
          status: string;
          task_id: string | null;
          trigger_id: string;
        };
        Insert: {
          created_at?: string;
          dedupe_key: string;
          detail?: Json | null;
          id?: string;
          org_id: string;
          reason?: string | null;
          status: string;
          task_id?: string | null;
          trigger_id: string;
        };
        Update: {
          created_at?: string;
          dedupe_key?: string;
          detail?: Json | null;
          id?: string;
          org_id?: string;
          reason?: string | null;
          status?: string;
          task_id?: string | null;
          trigger_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "trigger_firings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "trigger_firings_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "trigger_firings_trigger_id_fkey";
            columns: ["trigger_id"];
            isOneToOne: false;
            referencedRelation: "system_triggers";
            referencedColumns: ["id"];
          },
        ];
      };
      task_attachments: {
        Row: {
          created_at: string;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string | null;
          org_id: string;
          size_bytes: number | null;
          storage_path: string;
          task_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          file_name: string;
          id?: string;
          kind?: string;
          mime_type?: string | null;
          org_id: string;
          size_bytes?: number | null;
          storage_path: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          id?: string;
          kind?: string;
          mime_type?: string | null;
          org_id?: string;
          size_bytes?: number | null;
          storage_path?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_attachments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_attachments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      task_events: {
        Row: {
          created_at: string;
          detail: Json | null;
          event: string;
          github_delivery: string | null;
          id: string;
          task_id: string;
        };
        Insert: {
          created_at?: string;
          detail?: Json | null;
          event: string;
          github_delivery?: string | null;
          id?: string;
          task_id: string;
        };
        Update: {
          created_at?: string;
          detail?: Json | null;
          event?: string;
          github_delivery?: string | null;
          id?: string;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_events_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          agent_name: string | null;
          base_commit_sha: string | null;
          branch: string | null;
          completion_notification_mode: string;
          created_by_api_key_id: string | null;
          prompt_sig: string | null;
          signer_key_id: string | null;
          sig_nonce: string | null;
          commit_sha: string | null;
          completed_at: string | null;
          created_at: string;
          duration_seconds: number | null;
          error_message: string | null;
          files_touched: string[] | null;
          git_diff_stat: string | null;
          id: string;
          model: string | null;
          notify_on_completion: boolean;
          org_id: string;
          pr_url: string | null;
          priority: number;
          prompt: string;
          reasoning_effort: string | null;
          result_notes: string | null;
          started_at: string | null;
          status: string;
          system_id: string;
          title: string;
          tokens_used: number | null;
          trigger_id: string | null;
          user_id: string;
        };
        Insert: {
          agent_name?: string | null;
          base_commit_sha?: string | null;
          branch?: string | null;
          completion_notification_mode?: string;
          created_by_api_key_id?: string | null;
          prompt_sig?: string | null;
          signer_key_id?: string | null;
          sig_nonce?: string | null;
          commit_sha?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          error_message?: string | null;
          files_touched?: string[] | null;
          git_diff_stat?: string | null;
          id?: string;
          model?: string | null;
          notify_on_completion?: boolean;
          org_id: string;
          pr_url?: string | null;
          priority?: number;
          prompt: string;
          reasoning_effort?: string | null;
          result_notes?: string | null;
          started_at?: string | null;
          status?: string;
          system_id: string;
          title: string;
          tokens_used?: number | null;
          trigger_id?: string | null;
          user_id: string;
        };
        Update: {
          agent_name?: string | null;
          base_commit_sha?: string | null;
          branch?: string | null;
          completion_notification_mode?: string;
          created_by_api_key_id?: string | null;
          prompt_sig?: string | null;
          signer_key_id?: string | null;
          sig_nonce?: string | null;
          commit_sha?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          error_message?: string | null;
          files_touched?: string[] | null;
          git_diff_stat?: string | null;
          id?: string;
          model?: string | null;
          notify_on_completion?: boolean;
          org_id?: string;
          pr_url?: string | null;
          priority?: number;
          prompt?: string;
          reasoning_effort?: string | null;
          result_notes?: string | null;
          started_at?: string | null;
          status?: string;
          system_id?: string;
          title?: string;
          tokens_used?: number | null;
          trigger_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_trigger_id_fkey";
            columns: ["trigger_id"];
            isOneToOne: false;
            referencedRelation: "system_triggers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "orgs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_system_id_fkey";
            columns: ["system_id"];
            isOneToOne: false;
            referencedRelation: "systems";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_org_invite: {
        Args: { p_invite_id?: string | null; p_token?: string | null };
        Returns: string;
      };
      approve_task: { Args: { p_task: string }; Returns: undefined };
      create_org: { Args: { p_name: string; p_slug: string }; Returns: string };
      create_org_invite: {
        Args: { p_email?: string | null; p_kind: string; p_org: string; p_role?: string };
        Returns: Json;
      };
      is_org_admin: { Args: { p_org: string }; Returns: boolean };
      is_org_member: { Args: { p_org: string }; Returns: boolean };
      org_members_with_email: {
        Args: { p_org: string };
        Returns: {
          auto_approve_tasks: boolean;
          created_at: string;
          email: string;
          role: string;
          user_id: string;
        }[];
      };
      org_signing_keys: {
        Args: { p_org: string };
        Returns: {
          key_id: string;
          user_id: string;
          email: string;
          label: string | null;
          created_at: string;
          revoked_at: string | null;
          compromised_at: string | null;
        }[];
      };
      mark_signing_key_compromised: {
        Args: { p_org: string; p_key_id: string };
        Returns: undefined;
      };
      signing_key_status: {
        Args: { p_org: string; p_key_id: string };
        Returns: string;
      };
      task_creator_profile: {
        Args: { p_task: string };
        Returns: {
          creator_account_created_at: string;
          creator_email: string | null;
          creator_member_since: string | null;
          creator_role: string | null;
          creator_user_id: string;
          signer_email: string | null;
          signer_key_compromised_at: string | null;
          signer_key_created_at: string | null;
          signer_key_distrust_pr_opened_at: string | null;
          signer_key_id: string | null;
          signer_key_label: string | null;
          signer_key_revoked_at: string | null;
          signer_key_status: string;
          signer_public_key: string | null;
          signer_role: string | null;
          signer_user_id: string | null;
        }[];
      };
      org_role: { Args: { p_org: string }; Returns: string };
      org_domain_policy: { Args: { p_org: string }; Returns: string[] | null };
      remove_org_member: { Args: { p_org: string; p_user: string }; Returns: undefined };
      sync_domain_memberships: { Args: Record<string, never>; Returns: string[] };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
