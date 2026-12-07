import { useQuery } from "@tanstack/react-query";
import axios from "axios";

interface SpotifyTrack {
  isPlaying: boolean;
  title: string;
  artist: string;
  album: string;
  albumArt?: string;
  spotifyUrl: string;
}

const REFRESH_TOKEN = process.env.REACT_APP_SPOTIFY_REFRESH_TOKEN;
const CLIENT_ID = process.env.REACT_APP_SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.REACT_APP_SPOTIFY_CLIENT_SECRET;

let cachedToken: { value: string; expiresAt: number } | null = null;

const getAccessToken = async (): Promise<string> => {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value;
  }

  if (!REFRESH_TOKEN || !CLIENT_ID || !CLIENT_SECRET) {
    throw new Error(
      "Spotify env vars missing at build time (REACT_APP_SPOTIFY_REFRESH_TOKEN / _CLIENT_ID / _CLIENT_SECRET)"
    );
  }

  const response = await axios.post(
    "https://accounts.spotify.com/api/token",
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: REFRESH_TOKEN,
    }).toString(),
    {
      headers: {
        Authorization: `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    }
  );

  const { access_token, expires_in } = response.data;
  // Refresh a minute early to avoid using a token right as it expires.
  cachedToken = {
    value: access_token,
    expiresAt: Date.now() + (expires_in - 60) * 1000,
  };
  return access_token;
};

const getCurrentTrack = async (): Promise<SpotifyTrack | null> => {
  try {
    const accessToken = await getAccessToken();

    const response = await axios.get(
      "https://api.spotify.com/v1/me/player/currently-playing",
      {
        params: { additional_types: "track,episode" },
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    // 204 = nothing playing (or private session)
    if (response.status === 204 || !response.data) {
      return null;
    }

    const { item, is_playing } = response.data;

    // Ads and some local/unsupported content come back with no item.
    if (!item) {
      return null;
    }

    if (item.type === "episode") {
      return {
        isPlaying: is_playing,
        title: item.name,
        artist: item.show?.name ?? "",
        album: item.show?.name ?? "",
        albumArt: item.images?.[0]?.url ?? item.show?.images?.[0]?.url,
        spotifyUrl: item.external_urls?.spotify,
      };
    }

    return {
      isPlaying: is_playing,
      title: item.name,
      artist: (item.artists ?? [])
        .map((artist: { name: string }) => artist.name)
        .join(", "),
      album: item.album?.name ?? "",
      albumArt: item.album?.images?.[0]?.url,
      spotifyUrl: item.external_urls?.spotify,
    };
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 401) {
        cachedToken = null;
      }
      console.error(
        "Error fetching current track:",
        error.response?.status,
        error.response?.data || error.message
      );
    } else {
      console.error("Error fetching current track:", error);
    }
    // Rethrow so the UI shows an error state instead of "not listening".
    throw error;
  }
};

export function useSpotify() {
  return useQuery({
    queryKey: ["spotify-current"],
    queryFn: getCurrentTrack,
    refetchInterval: 30000, // Refetch every 30 seconds
    staleTime: 10000, // Consider data stale after 10 seconds
    retry: 1,
  });
}
