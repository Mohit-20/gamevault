import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { friendActionSchema } from "@/lib/security/validation";
import type { FriendProfileSummary } from "@/types/gamevault";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = friendActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { action, targetId, username } = parsed.data;

  // --- Supabase mode ---
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();

    if (action === "send" && username) {
      const clean = username.toLowerCase().replace(/^@/, "");

      // Look up the target user by username
      const { data: targetProfile, error: lookupError } = await admin
        .from("profiles")
        .select("id")
        .eq("username", clean)
        .maybeSingle();

      if (lookupError) {
        return NextResponse.json({ error: "Could not look up user." }, { status: 500 });
      }

      if (!targetProfile) {
        return NextResponse.json({ error: `User "@${clean}" not found.` }, { status: 404 });
      }

      if (targetProfile.id === user.id) {
        return NextResponse.json({ error: "You cannot add yourself." }, { status: 400 });
      }

      // Check if friendship already exists
      const { data: existing } = await admin
        .from("friendships")
        .select("id, status")
        .or(
          `and(requester_id.eq.${user.id},addressee_id.eq.${targetProfile.id}),and(requester_id.eq.${targetProfile.id},addressee_id.eq.${user.id})`
        )
        .maybeSingle();

      if (existing) {
        return NextResponse.json({ error: "Friend request already exists." }, { status: 409 });
      }

      const { error: insertError } = await admin.from("friendships").insert({
        requester_id: user.id,
        addressee_id: targetProfile.id,
        status: "pending",
      });

      if (insertError) {
        return NextResponse.json({ error: "Could not send friend request." }, { status: 500 });
      }
    } else if ((action === "accept" || action === "decline") && targetId) {
      const newStatus = action === "accept" ? "accepted" : "declined";
      // Match by friendship row ID first; fall back to requester_id for callers
      // that send the friend's profile ID. Only the addressee may accept/decline.
      const { data: updatedById, error } = await admin
        .from("friendships")
        .update({ status: newStatus })
        .eq("id", targetId)
        .eq("addressee_id", user.id)
        .select("id");

      if (error) {
        return NextResponse.json({ error: "Could not update friendship." }, { status: 500 });
      }

      if (!updatedById || updatedById.length === 0) {
        const { error: fallbackError } = await admin
          .from("friendships")
          .update({ status: newStatus })
          .eq("requester_id", targetId)
          .eq("addressee_id", user.id)
          .eq("status", "pending");

        if (fallbackError) {
          return NextResponse.json({ error: "Could not update friendship." }, { status: 500 });
        }
      }
    } else if (action === "remove" && targetId) {
      const { data: deletedById, error } = await admin
        .from("friendships")
        .delete()
        .eq("id", targetId)
        .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`)
        .select("id");

      if (error) {
        return NextResponse.json({ error: "Could not remove friend." }, { status: 500 });
      }

      if (!deletedById || deletedById.length === 0) {
        const { error: fallbackError } = await admin
          .from("friendships")
          .delete()
          .or(
            `and(requester_id.eq.${user.id},addressee_id.eq.${targetId}),and(requester_id.eq.${targetId},addressee_id.eq.${user.id})`
          );

        if (fallbackError) {
          return NextResponse.json({ error: "Could not remove friend." }, { status: 500 });
        }
      }
    }

    // Return updated friends list
    const { data: friendships, error: fetchError } = await admin
      .from("friendships")
      .select(
        "id, requester_id, addressee_id, status, requester:profiles!friendships_requester_id_fkey(id, username, display_name, avatar_url, visibility), addressee:profiles!friendships_addressee_id_fkey(id, username, display_name, avatar_url, visibility)"
      )
      .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`);

    if (fetchError) {
      return NextResponse.json({ error: "Could not load friends." }, { status: 500 });
    }

    type JoinedProfile = {
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      visibility: string;
    };

    type FriendshipRow = {
      id: string;
      requester_id: string;
      addressee_id: string;
      status: string;
      requester: JoinedProfile | JoinedProfile[] | null;
      addressee: JoinedProfile | JoinedProfile[] | null;
    };

    // PostgREST returns a single object for many-to-one FK joins, but array
    // shapes can occur depending on generated client types. Handle both safely.
    const unwrapProfile = (
      val: JoinedProfile | JoinedProfile[] | null | undefined
    ): JoinedProfile | undefined => {
      if (!val) return undefined;
      return Array.isArray(val) ? val[0] : val;
    };

    const friends: FriendProfileSummary[] = ((friendships ?? []) as FriendshipRow[]).flatMap((row) => {
      const isSender = row.requester_id === user.id;
      const other = unwrapProfile(isSender ? row.addressee : row.requester);
      if (!other) return [];

      let friendshipStatus: FriendProfileSummary["friendshipStatus"];
      if (row.status === "accepted") {
        friendshipStatus = "accepted";
      } else if (row.status === "declined") {
        friendshipStatus = "declined";
      } else if (row.status === "blocked") {
        friendshipStatus = "blocked";
      } else if (isSender) {
        friendshipStatus = "pending";
      } else {
        friendshipStatus = "incoming";
      }

      return [{
        id: other.id,
        username: other.username,
        displayName: other.display_name,
        avatarUrl: other.avatar_url,
        visibility: other.visibility as FriendProfileSummary["visibility"],
        friendshipId: row.id,
        friendshipStatus,
      }];
    });

    return NextResponse.json({ friends });
  }

  // --- Local demo mode ---
  const friends = mutateDb((db) => {
    if (action === "accept" && targetId) {
      const f = db.friends.find((x) => x.id === targetId);
      if (f) f.friendshipStatus = "accepted";
    } else if (action === "decline" && targetId) {
      const f = db.friends.find((x) => x.id === targetId);
      if (f) f.friendshipStatus = "declined";
    } else if (action === "remove" && targetId) {
      db.friends = db.friends.filter((x) => x.id !== targetId);
    } else if (action === "send" && username) {
      const clean = username.toLowerCase().replace(/^@/, "");
      const exists = db.friends.some((f) => f.username.toLowerCase() === clean);
      if (!exists) {
        db.friends.push({
          id: `friend-${Date.now()}`,
          username: clean,
          displayName: username.replace(/^@/, ""),
          avatarUrl: null,
          visibility: "public",
          friendshipId: `fr-${Date.now()}`,
          friendshipStatus: "pending",
          stats: {
            totalPlaytimeMinutes: 0,
            gamesCompleted: 0,
            psTrophies: { bronze: 0, silver: 0, gold: 0, platinum: 0 },
            xboxGamerscore: 0,
            monthlyMinutes: 0,
          },
        });
      }
    }
    return db.friends;
  });

  return NextResponse.json({ friends });
}
