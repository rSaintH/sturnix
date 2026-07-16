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
          revoked?: boolean;
          user_id?: string;
        };
        Relationships: [];
      };
      github_app: {
        Row: {
          app_id: number | null;
          created_at: string;
          html_url: string | null;
          id: number;
          installation_id: number | null;
          installed_at: string | null;
          org: string | null;
          site_origin: string | null;
          slug: string | null;
        };
        Insert: {
          app_id?: number | null;
          created_at?: string;
          html_url?: string | null;
          id?: number;
          installation_id?: number | null;
          installed_at?: string | null;
          org?: string | null;
          site_origin?: string | null;
          slug?: string | null;
        };
        Update: {
          app_id?: number | null;
          created_at?: string;
          html_url?: string | null;
          id?: number;
          installation_id?: number | null;
          installed_at?: string | null;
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
      systems: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          repo: string | null;
          require_pr: boolean;
          slug: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          repo?: string | null;
          require_pr?: boolean;
          slug: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          repo?: string | null;
          require_pr?: boolean;
          slug?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      task_attachments: {
        Row: {
          created_at: string;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string | null;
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
          size_bytes?: number | null;
          storage_path?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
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
          branch: string | null;
          commit_sha: string | null;
          completed_at: string | null;
          created_at: string;
          duration_seconds: number | null;
          error_message: string | null;
          files_touched: string[] | null;
          git_diff_stat: string | null;
          id: string;
          model: string | null;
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
          user_id: string;
        };
        Insert: {
          agent_name?: string | null;
          branch?: string | null;
          commit_sha?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          error_message?: string | null;
          files_touched?: string[] | null;
          git_diff_stat?: string | null;
          id?: string;
          model?: string | null;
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
          user_id: string;
        };
        Update: {
          agent_name?: string | null;
          branch?: string | null;
          commit_sha?: string | null;
          completed_at?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          error_message?: string | null;
          files_touched?: string[] | null;
          git_diff_stat?: string | null;
          id?: string;
          model?: string | null;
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
          user_id?: string;
        };
        Relationships: [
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
      [_ in never]: never;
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
