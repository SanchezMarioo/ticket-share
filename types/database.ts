export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2";
  };
  public: {
    Tables: {
      additional_concept_allocations: {
        Row: {
          additional_concept_id: string;
          base_amount_cents: number;
          cent_adjustment_cents: number;
          final_allocated_cents: number;
          id: string;
          is_manual_override: boolean;
          participant_id: string;
          room_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          additional_concept_id: string;
          base_amount_cents: number;
          cent_adjustment_cents?: number;
          final_allocated_cents: number;
          id?: string;
          is_manual_override?: boolean;
          participant_id: string;
          room_id: string;
          updated_at?: string;
        };
        Update: {
          additional_concept_id?: string;
          base_amount_cents?: number;
          cent_adjustment_cents?: number;
          final_allocated_cents?: number;
          id?: string;
          is_manual_override?: boolean;
          participant_id?: string;
          room_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "additional_concept_allocations_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_aca_concept_in_room";
            columns: ["additional_concept_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "additional_concepts";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_aca_participant_in_room";
            columns: ["participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
        ];
      };
      additional_concepts: {
        Row: {
          amount_cents: number;
          concept_type: Database["public"]["Enums"]["concept_type"];
          created_at: string;
          created_by_participant_id: string;
          distribution_method: Database["public"]["Enums"]["concept_distribution_method"];
          id: string;
          input_mode: Database["public"]["Enums"]["concept_input_mode"];
          label: string;
          percentage_value: number | null;
          room_id: string;
          ticket_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          concept_type: Database["public"]["Enums"]["concept_type"];
          created_at?: string;
          created_by_participant_id: string;
          distribution_method?: Database["public"]["Enums"]["concept_distribution_method"];
          id?: string;
          input_mode?: Database["public"]["Enums"]["concept_input_mode"];
          label: string;
          percentage_value?: number | null;
          room_id: string;
          ticket_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          concept_type?: Database["public"]["Enums"]["concept_type"];
          created_at?: string;
          created_by_participant_id?: string;
          distribution_method?: Database["public"]["Enums"]["concept_distribution_method"];
          id?: string;
          input_mode?: Database["public"]["Enums"]["concept_input_mode"];
          label?: string;
          percentage_value?: number | null;
          room_id?: string;
          ticket_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "additional_concepts_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_ac_creator_in_room";
            columns: ["created_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_ac_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
        ];
      };
      guest_identities: {
        Row: {
          avatar_color: Database["public"]["Enums"]["participant_color_token"];
          converted_at: string | null;
          converted_to_user_id: string | null;
          created_at: string;
          display_name: string;
          id: string;
          last_seen_at: string;
          short_name: string;
          supabase_auth_user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          avatar_color?: Database["public"]["Enums"]["participant_color_token"];
          converted_at?: string | null;
          converted_to_user_id?: string | null;
          created_at?: string;
          display_name: string;
          id?: string;
          last_seen_at?: string;
          short_name: string;
          supabase_auth_user_id?: string | null;
        };
        Update: {
          avatar_color?: Database["public"]["Enums"]["participant_color_token"];
          converted_at?: string | null;
          converted_to_user_id?: string | null;
          created_at?: string;
          display_name?: string;
          id?: string;
          last_seen_at?: string;
          short_name?: string;
          supabase_auth_user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "guest_identities_converted_to_user_id_fkey";
            columns: ["converted_to_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      guest_sessions: {
        Row: {
          created_at: string;
          expires_at: string;
          guest_identity_id: string;
          id: string;
          last_used_at: string;
          recovery_token_hash: string | null;
          revoked_at: string | null;
          session_token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at: string;
          guest_identity_id: string;
          id?: string;
          last_used_at?: string;
          recovery_token_hash?: string | null;
          revoked_at?: string | null;
          session_token_hash: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          guest_identity_id?: string;
          id?: string;
          last_used_at?: string;
          recovery_token_hash?: string | null;
          revoked_at?: string | null;
          session_token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guest_sessions_guest_identity_id_fkey";
            columns: ["guest_identity_id"];
            isOneToOne: false;
            referencedRelation: "guest_identities";
            referencedColumns: ["id"];
          },
        ];
      };
      item_consumptions: {
        Row: {
          allocation_status: Database["public"]["Enums"]["consumption_status"];
          assignment_source: Database["public"]["Enums"]["consumption_source"];
          created_at: string;
          id: string;
          participant_id: string;
          quantity: number;
          room_id: string;
          ticket_id: string;
          ticket_item_id: string;
          updated_at: string;
          updated_by_participant_id: string;
        };
        ComputedFields: never;
        Insert: {
          allocation_status?: Database["public"]["Enums"]["consumption_status"];
          assignment_source?: Database["public"]["Enums"]["consumption_source"];
          created_at?: string;
          id?: string;
          participant_id: string;
          quantity: number;
          room_id: string;
          ticket_id: string;
          ticket_item_id: string;
          updated_at?: string;
          updated_by_participant_id: string;
        };
        Update: {
          allocation_status?: Database["public"]["Enums"]["consumption_status"];
          assignment_source?: Database["public"]["Enums"]["consumption_source"];
          created_at?: string;
          id?: string;
          participant_id?: string;
          quantity?: number;
          room_id?: string;
          ticket_id?: string;
          ticket_item_id?: string;
          updated_at?: string;
          updated_by_participant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_ic_item_in_room";
            columns: ["ticket_item_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "ticket_items";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_ic_item_in_ticket";
            columns: ["ticket_item_id", "ticket_id"];
            isOneToOne: false;
            referencedRelation: "ticket_items";
            referencedColumns: ["id", "ticket_id"];
          },
          {
            foreignKeyName: "fk_ic_participant_in_room";
            columns: ["participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_ic_ticket_participant_eligible";
            columns: ["ticket_id", "participant_id"];
            isOneToOne: false;
            referencedRelation: "ticket_participants";
            referencedColumns: ["ticket_id", "participant_id"];
          },
          {
            foreignKeyName: "fk_ic_updater_in_room";
            columns: ["updated_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "item_consumptions_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      manual_expense_allocations: {
        Row: {
          amount_cents: number;
          created_at: string;
          id: string;
          manual_expense_id: string;
          participant_id: string;
          room_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          created_at?: string;
          id?: string;
          manual_expense_id: string;
          participant_id: string;
          room_id: string;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          id?: string;
          manual_expense_id?: string;
          participant_id?: string;
          room_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_mea_expense_in_room";
            columns: ["manual_expense_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "manual_expenses";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_mea_participant_in_room";
            columns: ["participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "manual_expense_allocations_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      manual_expenses: {
        Row: {
          amount_cents: number;
          concept: string;
          created_at: string;
          created_by_participant_id: string;
          expense_date: string | null;
          id: string;
          room_id: string;
          ticket_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          concept: string;
          created_at?: string;
          created_by_participant_id: string;
          expense_date?: string | null;
          id?: string;
          room_id: string;
          ticket_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          concept?: string;
          created_at?: string;
          created_by_participant_id?: string;
          expense_date?: string | null;
          id?: string;
          room_id?: string;
          ticket_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_me_creator_in_room";
            columns: ["created_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_me_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "manual_expenses_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          action_path: string | null;
          body: string;
          created_at: string;
          event_id: string | null;
          id: string;
          notification_type: string;
          read_at: string | null;
          recipient_guest_id: string | null;
          recipient_user_id: string | null;
          room_id: string | null;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          action_path?: string | null;
          body: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          notification_type: string;
          read_at?: string | null;
          recipient_guest_id?: string | null;
          recipient_user_id?: string | null;
          room_id?: string | null;
          title: string;
        };
        Update: {
          action_path?: string | null;
          body?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          notification_type?: string;
          read_at?: string | null;
          recipient_guest_id?: string | null;
          recipient_user_id?: string | null;
          room_id?: string | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "room_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_recipient_guest_id_fkey";
            columns: ["recipient_guest_id"];
            isOneToOne: false;
            referencedRelation: "guest_identities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_recipient_user_id_fkey";
            columns: ["recipient_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      participant_balance_snapshots: {
        Row: {
          breakdown_payload: NonNullable<Json>;
          cent_adjustment_cents: number;
          created_at: string;
          discounts_cents: number;
          explicit_items_cents: number;
          id: string;
          leftover_items_cents: number;
          manual_expenses_cents: number;
          others_cents: number;
          participant_color_snapshot: Database["public"]["Enums"]["participant_color_token"];
          participant_id: string;
          participant_name_snapshot: string;
          room_id: string;
          snapshot_id: string;
          taxes_cents: number;
          tips_cents: number;
          total_due_cents: number;
        };
        ComputedFields: never;
        Insert: {
          breakdown_payload: NonNullable<Json>;
          cent_adjustment_cents?: number;
          created_at?: string;
          discounts_cents: number;
          explicit_items_cents: number;
          id?: string;
          leftover_items_cents: number;
          manual_expenses_cents: number;
          others_cents: number;
          participant_color_snapshot: Database["public"]["Enums"]["participant_color_token"];
          participant_id: string;
          participant_name_snapshot: string;
          room_id: string;
          snapshot_id: string;
          taxes_cents: number;
          tips_cents: number;
          total_due_cents: number;
        };
        Update: {
          breakdown_payload?: NonNullable<Json>;
          cent_adjustment_cents?: number;
          created_at?: string;
          discounts_cents?: number;
          explicit_items_cents?: number;
          id?: string;
          leftover_items_cents?: number;
          manual_expenses_cents?: number;
          others_cents?: number;
          participant_color_snapshot?: Database["public"]["Enums"]["participant_color_token"];
          participant_id?: string;
          participant_name_snapshot?: string;
          room_id?: string;
          snapshot_id?: string;
          taxes_cents?: number;
          tips_cents?: number;
          total_due_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fk_pbs_participant_in_room";
            columns: ["participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_pbs_snapshot_in_room";
            columns: ["snapshot_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_balance_snapshots";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "participant_balance_snapshots_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_access_secrets: {
        Row: {
          failed_pin_attempts: number;
          pin_hash: string;
          pin_locked_until: string | null;
          pin_updated_at: string;
          room_id: string;
        };
        ComputedFields: never;
        Insert: {
          failed_pin_attempts?: number;
          pin_hash: string;
          pin_locked_until?: string | null;
          pin_updated_at?: string;
          room_id: string;
        };
        Update: {
          failed_pin_attempts?: number;
          pin_hash?: string;
          pin_locked_until?: string | null;
          pin_updated_at?: string;
          room_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "room_access_secrets_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: true;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_balance_snapshots: {
        Row: {
          created_at: string;
          currency: string;
          discounts_total_cents: number;
          finalized_by_participant_id: string;
          id: string;
          items_total_cents: number;
          manual_expenses_total_cents: number;
          others_total_cents: number;
          room_grand_total_cents: number;
          room_id: string;
          snapshot_details: Json | null;
          snapshot_version: number;
          taxes_total_cents: number;
          tips_total_cents: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency: string;
          discounts_total_cents: number;
          finalized_by_participant_id: string;
          id?: string;
          items_total_cents: number;
          manual_expenses_total_cents: number;
          others_total_cents: number;
          room_grand_total_cents: number;
          room_id: string;
          snapshot_details?: Json | null;
          snapshot_version?: number;
          taxes_total_cents: number;
          tips_total_cents: number;
        };
        Update: {
          created_at?: string;
          currency?: string;
          discounts_total_cents?: number;
          finalized_by_participant_id?: string;
          id?: string;
          items_total_cents?: number;
          manual_expenses_total_cents?: number;
          others_total_cents?: number;
          room_grand_total_cents?: number;
          room_id?: string;
          snapshot_details?: Json | null;
          snapshot_version?: number;
          taxes_total_cents?: number;
          tips_total_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fk_rbs_finalizer_in_room";
            columns: ["finalized_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "room_balance_snapshots_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: true;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_events: {
        Row: {
          actor_participant_id: string | null;
          actor_type: string;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          event_type: string;
          id: string;
          payload: NonNullable<Json>;
          room_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_participant_id?: string | null;
          actor_type: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          event_type: string;
          id?: string;
          payload?: NonNullable<Json>;
          room_id: string;
        };
        Update: {
          actor_participant_id?: string | null;
          actor_type?: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          event_type?: string;
          id?: string;
          payload?: NonNullable<Json>;
          room_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_re_actor_in_room";
            columns: ["actor_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "room_events_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_identity_conflicts: {
        Row: {
          conflict_details: NonNullable<Json>;
          conflict_reason: string;
          created_at: string;
          id: string;
          resolution_action: string | null;
          resolved_at: string | null;
          resolved_by_participant_id: string | null;
          room_id: string;
          source_participant_id: string;
          status: Database["public"]["Enums"]["conflict_status"];
          target_participant_id: string;
        };
        ComputedFields: never;
        Insert: {
          conflict_details?: NonNullable<Json>;
          conflict_reason: string;
          created_at?: string;
          id?: string;
          resolution_action?: string | null;
          resolved_at?: string | null;
          resolved_by_participant_id?: string | null;
          room_id: string;
          source_participant_id: string;
          status?: Database["public"]["Enums"]["conflict_status"];
          target_participant_id: string;
        };
        Update: {
          conflict_details?: NonNullable<Json>;
          conflict_reason?: string;
          created_at?: string;
          id?: string;
          resolution_action?: string | null;
          resolved_at?: string | null;
          resolved_by_participant_id?: string | null;
          room_id?: string;
          source_participant_id?: string;
          status?: Database["public"]["Enums"]["conflict_status"];
          target_participant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_ric_resolver_in_room";
            columns: ["resolved_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_ric_source_in_room";
            columns: ["source_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_ric_target_in_room";
            columns: ["target_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "room_identity_conflicts_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_invitations: {
        Row: {
          created_at: string;
          created_by_participant_id: string;
          expires_at: string | null;
          id: string;
          max_uses: number | null;
          revoked_at: string | null;
          room_id: string;
          token_hash: string;
          uses_count: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by_participant_id: string;
          expires_at?: string | null;
          id?: string;
          max_uses?: number | null;
          revoked_at?: string | null;
          room_id: string;
          token_hash: string;
          uses_count?: number;
        };
        Update: {
          created_at?: string;
          created_by_participant_id?: string;
          expires_at?: string | null;
          id?: string;
          max_uses?: number | null;
          revoked_at?: string | null;
          room_id?: string;
          token_hash?: string;
          uses_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fk_room_invitations_creator_in_room";
            columns: ["created_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "room_invitations_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_participants: {
        Row: {
          avatar_url: string | null;
          color_token: Database["public"]["Enums"]["participant_color_token"];
          confirmation_invalidated_at: string | null;
          confirmation_status: Database["public"]["Enums"]["confirmation_status"];
          confirmed_at: string | null;
          display_name: string;
          guest_identity_id: string | null;
          id: string;
          joined_at: string;
          left_at: string | null;
          left_handling_strategy: Database["public"]["Enums"]["left_handling_strategy"] | null;
          participant_kind: Database["public"]["Enums"]["participant_kind"];
          role: Database["public"]["Enums"]["participant_role"];
          room_id: string;
          short_name: string;
          status: Database["public"]["Enums"]["participant_status"];
          ticket_participation_scope: Database["public"]["Enums"]["ticket_participation_scope"];
          ticket_scope_effective_from: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          color_token: Database["public"]["Enums"]["participant_color_token"];
          confirmation_invalidated_at?: string | null;
          confirmation_status?: Database["public"]["Enums"]["confirmation_status"];
          confirmed_at?: string | null;
          display_name: string;
          guest_identity_id?: string | null;
          id?: string;
          joined_at?: string;
          left_at?: string | null;
          left_handling_strategy?: Database["public"]["Enums"]["left_handling_strategy"] | null;
          participant_kind: Database["public"]["Enums"]["participant_kind"];
          role?: Database["public"]["Enums"]["participant_role"];
          room_id: string;
          short_name: string;
          status?: Database["public"]["Enums"]["participant_status"];
          ticket_participation_scope?: Database["public"]["Enums"]["ticket_participation_scope"];
          ticket_scope_effective_from?: string;
          user_id?: string | null;
        };
        Update: {
          avatar_url?: string | null;
          color_token?: Database["public"]["Enums"]["participant_color_token"];
          confirmation_invalidated_at?: string | null;
          confirmation_status?: Database["public"]["Enums"]["confirmation_status"];
          confirmed_at?: string | null;
          display_name?: string;
          guest_identity_id?: string | null;
          id?: string;
          joined_at?: string;
          left_at?: string | null;
          left_handling_strategy?: Database["public"]["Enums"]["left_handling_strategy"] | null;
          participant_kind?: Database["public"]["Enums"]["participant_kind"];
          role?: Database["public"]["Enums"]["participant_role"];
          room_id?: string;
          short_name?: string;
          status?: Database["public"]["Enums"]["participant_status"];
          ticket_participation_scope?: Database["public"]["Enums"]["ticket_participation_scope"];
          ticket_scope_effective_from?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "room_participants_guest_identity_id_fkey";
            columns: ["guest_identity_id"];
            isOneToOne: false;
            referencedRelation: "guest_identities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_participants_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_participants_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      rooms: {
        Row: {
          access_mode: Database["public"]["Enums"]["room_access_mode"];
          created_at: string;
          currency: string;
          description: string | null;
          finished_at: string | null;
          host_user_id: string;
          id: string;
          is_discoverable: boolean;
          last_activity_at: string;
          locked_at: string | null;
          name: string;
          registration_requirement: Database["public"]["Enums"]["room_registration_requirement"];
          retention_warning_sent_at: string | null;
          room_code: string;
          status: Database["public"]["Enums"]["room_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          access_mode?: Database["public"]["Enums"]["room_access_mode"];
          created_at?: string;
          currency?: string;
          description?: string | null;
          finished_at?: string | null;
          host_user_id: string;
          id?: string;
          is_discoverable?: boolean;
          last_activity_at?: string;
          locked_at?: string | null;
          name: string;
          registration_requirement?: Database["public"]["Enums"]["room_registration_requirement"];
          retention_warning_sent_at?: string | null;
          room_code: string;
          status?: Database["public"]["Enums"]["room_status"];
          updated_at?: string;
        };
        Update: {
          access_mode?: Database["public"]["Enums"]["room_access_mode"];
          created_at?: string;
          currency?: string;
          description?: string | null;
          finished_at?: string | null;
          host_user_id?: string;
          id?: string;
          is_discoverable?: boolean;
          last_activity_at?: string;
          locked_at?: string | null;
          name?: string;
          registration_requirement?: Database["public"]["Enums"]["room_registration_requirement"];
          retention_warning_sent_at?: string | null;
          room_code?: string;
          status?: Database["public"]["Enums"]["room_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rooms_host_user_id_fkey";
            columns: ["host_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      storage_deletion_queue: {
        Row: {
          attempts: number;
          bucket_id: string;
          created_at: string;
          id: string;
          last_error: string | null;
          object_path: string;
          processed_at: string | null;
          reason: string;
          scheduled_for: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          bucket_id?: string;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          object_path: string;
          processed_at?: string | null;
          reason: string;
          scheduled_for?: string;
        };
        Update: {
          attempts?: number;
          bucket_id?: string;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          object_path?: string;
          processed_at?: string | null;
          reason?: string;
          scheduled_for?: string;
        };
        Relationships: [];
      };
      ticket_items: {
        Row: {
          category: string | null;
          created_at: string;
          display_order: number;
          gross_total_cents: number | null;
          id: string;
          line_discount_cents: number;
          name: string;
          note: string | null;
          promo_label: string | null;
          quantity: number;
          room_id: string;
          ticket_id: string;
          total_price_cents: number;
          unit_of_measure: string;
          unit_price_cents: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string;
          display_order?: number;
          gross_total_cents?: number | null;
          id?: string;
          line_discount_cents?: number;
          name: string;
          note?: string | null;
          promo_label?: string | null;
          quantity: number;
          room_id: string;
          ticket_id: string;
          total_price_cents: number;
          unit_of_measure?: string;
          unit_price_cents: number;
          updated_at?: string;
        };
        Update: {
          category?: string | null;
          created_at?: string;
          display_order?: number;
          gross_total_cents?: number | null;
          id?: string;
          line_discount_cents?: number;
          name?: string;
          note?: string | null;
          promo_label?: string | null;
          quantity?: number;
          room_id?: string;
          ticket_id?: string;
          total_price_cents?: number;
          unit_of_measure?: string;
          unit_price_cents?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_ti_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "ticket_items_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      ticket_ocr_extractions: {
        Row: {
          ai_model: string | null;
          ai_structured_payload: Json | null;
          confidence_score: number | null;
          created_at: string;
          error_message: string | null;
          id: string;
          ocr_provider: string;
          ocr_raw_payload: Json | null;
          room_id: string;
          status: Database["public"]["Enums"]["ocr_status"];
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          ai_model?: string | null;
          ai_structured_payload?: Json | null;
          confidence_score?: number | null;
          created_at?: string;
          error_message?: string | null;
          id?: string;
          ocr_provider: string;
          ocr_raw_payload?: Json | null;
          room_id: string;
          status: Database["public"]["Enums"]["ocr_status"];
          ticket_id: string;
        };
        Update: {
          ai_model?: string | null;
          ai_structured_payload?: Json | null;
          confidence_score?: number | null;
          created_at?: string;
          error_message?: string | null;
          id?: string;
          ocr_provider?: string;
          ocr_raw_payload?: Json | null;
          room_id?: string;
          status?: Database["public"]["Enums"]["ocr_status"];
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_toe_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "ticket_ocr_extractions_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      ticket_participants: {
        Row: {
          created_at: string;
          id: string;
          inclusion_reason: string;
          is_eligible: boolean;
          participant_id: string;
          room_id: string;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          inclusion_reason?: string;
          is_eligible?: boolean;
          participant_id: string;
          room_id: string;
          ticket_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          inclusion_reason?: string;
          is_eligible?: boolean;
          participant_id?: string;
          room_id?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_tp_participant_in_room";
            columns: ["participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_tp_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "ticket_participants_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      ticket_revisions: {
        Row: {
          after_snapshot: NonNullable<Json>;
          before_snapshot: NonNullable<Json>;
          change_summary: string;
          created_at: string;
          edited_by_participant_id: string;
          id: string;
          room_id: string;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          after_snapshot: NonNullable<Json>;
          before_snapshot: NonNullable<Json>;
          change_summary: string;
          created_at?: string;
          edited_by_participant_id: string;
          id?: string;
          room_id: string;
          ticket_id: string;
        };
        Update: {
          after_snapshot?: NonNullable<Json>;
          before_snapshot?: NonNullable<Json>;
          change_summary?: string;
          created_at?: string;
          edited_by_participant_id?: string;
          id?: string;
          room_id?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_tr_editor_in_room";
            columns: ["edited_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "fk_tr_ticket_in_room";
            columns: ["ticket_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "ticket_revisions_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      tickets: {
        Row: {
          created_at: string;
          created_by_participant_id: string;
          declared_total_cents: number | null;
          id: string;
          items_subtotal_cents: number;
          merchant_name: string | null;
          ocr_status: Database["public"]["Enums"]["ocr_status"];
          photo_deleted_at: string | null;
          photo_expires_at: string | null;
          photo_mime_type: string | null;
          photo_size_bytes: number | null;
          photo_storage_path: string | null;
          photo_uploaded_at: string | null;
          prices_include_vat: boolean;
          room_id: string;
          status: Database["public"]["Enums"]["ticket_status"];
          ticket_date: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by_participant_id: string;
          declared_total_cents?: number | null;
          id?: string;
          items_subtotal_cents?: number;
          merchant_name?: string | null;
          ocr_status?: Database["public"]["Enums"]["ocr_status"];
          photo_deleted_at?: string | null;
          photo_expires_at?: string | null;
          photo_mime_type?: string | null;
          photo_size_bytes?: number | null;
          photo_storage_path?: string | null;
          photo_uploaded_at?: string | null;
          prices_include_vat?: boolean;
          room_id: string;
          status?: Database["public"]["Enums"]["ticket_status"];
          ticket_date?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by_participant_id?: string;
          declared_total_cents?: number | null;
          id?: string;
          items_subtotal_cents?: number;
          merchant_name?: string | null;
          ocr_status?: Database["public"]["Enums"]["ocr_status"];
          photo_deleted_at?: string | null;
          photo_expires_at?: string | null;
          photo_mime_type?: string | null;
          photo_size_bytes?: number | null;
          photo_storage_path?: string | null;
          photo_uploaded_at?: string | null;
          prices_include_vat?: boolean;
          room_id?: string;
          status?: Database["public"]["Enums"]["ticket_status"];
          ticket_date?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fk_tickets_creator_in_room";
            columns: ["created_by_participant_id", "room_id"];
            isOneToOne: false;
            referencedRelation: "room_participants";
            referencedColumns: ["id", "room_id"];
          },
          {
            foreignKeyName: "tickets_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      user_currency_statistics: {
        Row: {
          cumulative_consumed_cents: number;
          currency: string;
          finalized_rooms_count: number;
          id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cumulative_consumed_cents?: number;
          currency: string;
          finalized_rooms_count?: number;
          id?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          cumulative_consumed_cents?: number;
          currency?: string;
          finalized_rooms_count?: number;
          id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_currency_statistics_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      user_preferences: {
        Row: {
          default_currency: string;
          locale: string;
          notify_participant_changes: boolean;
          notify_retention_warnings: boolean;
          notify_room_activity: boolean;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          default_currency?: string;
          locale?: string;
          notify_participant_changes?: boolean;
          notify_retention_warnings?: boolean;
          notify_room_activity?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          default_currency?: string;
          locale?: string;
          notify_participant_changes?: boolean;
          notify_retention_warnings?: boolean;
          notify_room_activity?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_preferences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      user_statistics: {
        Row: {
          rooms_finalized_count: number;
          rooms_hosted_count: number;
          rooms_participated_count: number;
          tickets_shared_count: number;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          rooms_finalized_count?: number;
          rooms_hosted_count?: number;
          rooms_participated_count?: number;
          tickets_shared_count?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          rooms_finalized_count?: number;
          rooms_hosted_count?: number;
          rooms_participated_count?: number;
          tickets_shared_count?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_statistics_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      users: {
        Row: {
          anonymized_at: string | null;
          avatar_url: string | null;
          clerk_user_id: string;
          created_at: string;
          default_color: Database["public"]["Enums"]["participant_color_token"];
          deleted_at: string | null;
          display_name: string;
          email: string;
          id: string;
          short_name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          anonymized_at?: string | null;
          avatar_url?: string | null;
          clerk_user_id: string;
          created_at?: string;
          default_color?: Database["public"]["Enums"]["participant_color_token"];
          deleted_at?: string | null;
          display_name: string;
          email: string;
          id?: string;
          short_name: string;
          updated_at?: string;
        };
        Update: {
          anonymized_at?: string | null;
          avatar_url?: string | null;
          clerk_user_id?: string;
          created_at?: string;
          default_color?: Database["public"]["Enums"]["participant_color_token"];
          deleted_at?: string | null;
          display_name?: string;
          email?: string;
          id?: string;
          short_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      attach_ticket_photo: {
        Args: {
          p_mime_type: string;
          p_size_bytes: number;
          p_storage_path: string;
          p_ticket_id: string;
        };
        Returns: undefined;
      };
      attempt_join_room: {
        Args: {
          p_invitation_token?: string;
          p_pin_secret?: string;
          p_room_id: string;
          p_ticket_scope?: Database["public"]["Enums"]["ticket_participation_scope"];
        };
        Returns: Json;
      };
      convert_guest_to_user: {
        Args: { p_guest_session_secret?: string; p_recovery_secret?: string };
        Returns: Json;
      };
      create_room: {
        Args: {
          p_access_mode?: Database["public"]["Enums"]["room_access_mode"];
          p_currency?: string;
          p_description?: string;
          p_is_discoverable?: boolean;
          p_name: string;
          p_pin_secret?: string;
          p_registration_requirement?: Database["public"]["Enums"]["room_registration_requirement"];
          p_room_code?: string;
        };
        Returns: string;
      };
      create_ticket: {
        Args: {
          p_concepts?: Json;
          p_declared_total_cents?: number;
          p_items?: Json;
          p_merchant_name?: string;
          p_prices_include_vat?: boolean;
          p_room_id: string;
          p_status?: Database["public"]["Enums"]["ticket_status"];
          p_title: string;
        };
        Returns: string;
      };
      delete_additional_concept: {
        Args: { p_concept_id: string };
        Returns: undefined;
      };
      delete_clerk_user_from_webhook: {
        Args: {
          p_clerk_user_id: string;
          p_event_ts_ms: number;
          p_svix_id: string;
        };
        Returns: Json;
      };
      delete_ticket_safely: {
        Args: { p_confirm_with_consumptions?: boolean; p_ticket_id: string };
        Returns: Json;
      };
      finalize_room: { Args: { p_room_id: string }; Returns: string };
      get_guest_room_additional_concepts: {
        Args: { p_room_id: string; p_session_token_hash: string };
        Returns: Json;
      };
      get_guest_room_balance_snapshot: {
        Args: { p_room_id: string; p_session_token_hash: string };
        Returns: Json;
      };
      get_guest_room_detail: {
        Args: { p_room_id: string; p_session_token_hash: string };
        Returns: Json;
      };
      get_guest_room_tickets: {
        Args: { p_room_id: string; p_session_token_hash: string };
        Returns: Json;
      };
      get_guest_session_context: {
        Args: { p_session_token_hash: string };
        Returns: Json;
      };
      guest_upsert_item_consumption: {
        Args: {
          p_quantity: number;
          p_session_token_hash: string;
          p_ticket_item_id: string;
        };
        Returns: string;
      };
      join_room: {
        Args: {
          p_invitation_token?: string;
          p_pin_secret?: string;
          p_room_id: string;
          p_ticket_scope?: Database["public"]["Enums"]["ticket_participation_scope"];
        };
        Returns: string;
      };
      join_room_as_guest: {
        Args: {
          p_avatar_color?: Database["public"]["Enums"]["participant_color_token"];
          p_display_name?: string;
          p_existing_session_token_hash?: string;
          p_invitation_token?: string;
          p_new_session_token_hash?: string;
          p_pin_secret?: string;
          p_room_code?: string;
          p_session_expires_at?: string;
          p_short_name?: string;
          p_ticket_scope?: Database["public"]["Enums"]["ticket_participation_scope"];
        };
        Returns: Json;
      };
      leave_room_as_guest: {
        Args: {
          p_room_id: string;
          p_session_token_hash: string;
          p_strategy: Database["public"]["Enums"]["left_handling_strategy"];
        };
        Returns: undefined;
      };
      lock_room: { Args: { p_room_id: string }; Returns: undefined };
      record_ticket_ocr_extraction: {
        Args: {
          p_ai_model: string;
          p_ai_structured_payload: Json;
          p_concepts?: Json;
          p_confidence_score: number;
          p_error_message?: string;
          p_extracted_declared_total_cents?: number;
          p_extracted_merchant?: string;
          p_extracted_prices_include_vat?: boolean;
          p_items?: Json;
          p_ocr_provider: string;
          p_ocr_raw_payload: Json;
          p_ocr_status: Database["public"]["Enums"]["ocr_status"];
          p_replace_draft_items?: boolean;
          p_ticket_id: string;
        };
        Returns: string;
      };
      remove_or_leave_participant: {
        Args: {
          p_participant_id: string;
          p_room_id: string;
          p_strategy: Database["public"]["Enums"]["left_handling_strategy"];
          p_target_status: Database["public"]["Enums"]["participant_status"];
        };
        Returns: undefined;
      };
      resolve_identity_conflict: {
        Args: {
          p_conflict_id: string;
          p_resolution: Database["public"]["Enums"]["conflict_status"];
          p_resolution_action: string;
        };
        Returns: undefined;
      };
      resolve_room_entry: {
        Args: { p_invitation_token?: string; p_room_code?: string };
        Returns: Json;
      };
      resolve_room_entry_public: {
        Args: { p_invitation_token?: string; p_room_code?: string };
        Returns: Json;
      };
      revoke_guest_session: {
        Args: { p_session_token_hash: string };
        Returns: boolean;
      };
      save_ticket_review_and_items: {
        Args: {
          p_change_summary?: string;
          p_concepts?: Json;
          p_declared_total_cents?: number;
          p_force_delete_consumptions?: boolean;
          p_items?: Json;
          p_merchant_name?: string;
          p_prices_include_vat?: boolean;
          p_publish?: boolean;
          p_ticket_id: string;
          p_title: string;
        };
        Returns: Json;
      };
      set_ticket_ocr_processing: {
        Args: { p_ticket_id: string };
        Returns: undefined;
      };
      set_ticket_status: {
        Args: {
          p_target_status: Database["public"]["Enums"]["ticket_status"];
          p_ticket_id: string;
        };
        Returns: undefined;
      };
      sync_clerk_user_from_webhook: {
        Args: {
          p_avatar_url?: string;
          p_clerk_user_id: string;
          p_display_name: string;
          p_email: string;
          p_event_ts_ms: number;
          p_event_type: string;
          p_short_name: string;
          p_svix_id: string;
        };
        Returns: Json;
      };
      sync_current_user: {
        Args: {
          p_avatar_url?: string;
          p_display_name: string;
          p_email: string;
          p_short_name: string;
        };
        Returns: string;
      };
      transfer_room_host: {
        Args: { p_room_id: string; p_target_participant_id: string };
        Returns: undefined;
      };
      unlock_room: {
        Args: {
          p_room_id: string;
          p_target_status?: Database["public"]["Enums"]["room_status"];
        };
        Returns: undefined;
      };
      update_guest_own_confirmation: {
        Args: {
          p_confirmation_status: Database["public"]["Enums"]["confirmation_status"];
          p_room_id: string;
          p_session_token_hash: string;
        };
        Returns: boolean;
      };
      update_managed_participant_confirmation: {
        Args: {
          p_confirmation_status: Database["public"]["Enums"]["confirmation_status"];
          p_participant_id: string;
          p_room_id: string;
        };
        Returns: boolean;
      };
      update_own_confirmation: {
        Args: {
          p_confirmation_status: Database["public"]["Enums"]["confirmation_status"];
          p_room_id: string;
        };
        Returns: boolean;
      };
      update_ticket_item_quantity: {
        Args: {
          p_new_quantity: number;
          p_new_total_price_cents?: number;
          p_ticket_item_id: string;
        };
        Returns: undefined;
      };
      upsert_additional_concept: {
        Args: {
          p_amount_cents?: number;
          p_concept_id?: string;
          p_concept_type?: Database["public"]["Enums"]["concept_type"];
          p_distribution_method?: Database["public"]["Enums"]["concept_distribution_method"];
          p_input_mode?: Database["public"]["Enums"]["concept_input_mode"];
          p_label?: string;
          p_manual_allocations?: Json;
          p_percentage_value?: number;
          p_room_id: string;
          p_ticket_id?: string;
        };
        Returns: string;
      };
      upsert_item_consumption: {
        Args: {
          p_participant_id: string;
          p_quantity: number;
          p_ticket_item_id: string;
        };
        Returns: string;
      };
    };
    Enums: {
      concept_distribution_method: "proportional" | "equal" | "manual";
      concept_input_mode: "fixed_amount" | "percentage";
      concept_type: "tax" | "discount" | "tip" | "other";
      confirmation_status: "pending" | "confirmed";
      conflict_status: "pending_host_review" | "merged" | "kept_separate" | "rejected";
      consumption_source: "self_assigned" | "host_assigned";
      consumption_status: "active" | "frozen";
      left_handling_strategy:
        "keep_consumptions" | "release_consumptions" | "redistribute_remaining";
      ocr_status: "none" | "pending" | "completed" | "failed";
      participant_color_token:
        "teal" | "cobalt" | "ochre" | "plum" | "rose" | "cyan" | "olive" | "indigo";
      participant_kind: "registered" | "guest" | "managed";
      participant_role: "host" | "participant";
      participant_status: "active" | "left" | "removed";
      room_access_mode: "abierta" | "por_codigo" | "solo_invitacion";
      room_registration_requirement: "opcional" | "obligatorio";
      room_status: "abierta" | "pendiente_revision" | "bloqueada" | "finalizada";
      ticket_participation_scope: "all_existing_and_future" | "future_only";
      ticket_status: "draft" | "ocr_processing" | "active" | "ready" | "locked";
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
    Enums: {
      concept_distribution_method: ["proportional", "equal", "manual"],
      concept_input_mode: ["fixed_amount", "percentage"],
      concept_type: ["tax", "discount", "tip", "other"],
      confirmation_status: ["pending", "confirmed"],
      conflict_status: ["pending_host_review", "merged", "kept_separate", "rejected"],
      consumption_source: ["self_assigned", "host_assigned"],
      consumption_status: ["active", "frozen"],
      left_handling_strategy: [
        "keep_consumptions",
        "release_consumptions",
        "redistribute_remaining",
      ],
      ocr_status: ["none", "pending", "completed", "failed"],
      participant_color_token: [
        "teal",
        "cobalt",
        "ochre",
        "plum",
        "rose",
        "cyan",
        "olive",
        "indigo",
      ],
      participant_kind: ["registered", "guest", "managed"],
      participant_role: ["host", "participant"],
      participant_status: ["active", "left", "removed"],
      room_access_mode: ["abierta", "por_codigo", "solo_invitacion"],
      room_registration_requirement: ["opcional", "obligatorio"],
      room_status: ["abierta", "pendiente_revision", "bloqueada", "finalizada"],
      ticket_participation_scope: ["all_existing_and_future", "future_only"],
      ticket_status: ["draft", "ocr_processing", "active", "ready", "locked"],
    },
  },
} as const;
