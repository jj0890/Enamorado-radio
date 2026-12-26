import { pgTable, text, serial, integer, boolean, timestamp, varchar, jsonb , type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from 'drizzle-orm';
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Core Content Types
// =================

// Shows - Radio show series/programs
export const shows = pgTable("shows", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(), // Display name (e.g., "Footwork Fridays")
  slug: text("slug").notNull().unique(), // URL/file-safe slug (e.g., "footwork-fridays")
  description: text("description"),
  hostName: text("host_name"), // Primary host
  genre: text("genre"),
  tags: text("tags").array(),
  artworkUrl: text("artwork_url"),
  status: text("status").notNull().default("active"), // active, archived
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Episodes - Main audio content (replaces shows, mixUploads, etc.)
export const episodes = pgTable("episodes", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  hostName: text("host_name").notNull(),
  seriesTitle: text("series_title"), // e.g., "Late Night Sessions", "Footwork Fridays"
  episodeNumber: integer("episode_number"),
  airDate: timestamp("air_date").notNull(),
  duration: integer("duration").notNull(), // in seconds
  audioUrl: text("audio_url").notNull(), // SoundCloud, Mixcloud, or direct file
  artworkUrl: text("artwork_url"),
  genre: text("genre").notNull(),
  tags: text("tags").array(), // ["RAP", "HIP HOP", "RNB"]
  tracklist: text("tracklist"), // JSON string of track array: [{"artist": "...", "title": "...", "timestamp": 0}]
  status: text("status").notNull().default("published"), // draft, published, featured
  isLive: boolean("is_live").default(false),
  isFeatured: boolean("is_featured").default(false),
  showId: integer("show_id").references(() => shows.id), // programme it belongs to
  hostId: integer("host_id"), // account credited; hostName stays if the account is deactivated
  guests: text("guests").array(),
  artworkCredit: text("artwork_credit"),
  viewCount: integer("view_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// Guides - Thematic entry points with embedded episodes
export const guides = pgTable("guides", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description").notNull(),
  authorName: text("author_name").notNull(),
  guideType: text("guide_type").notNull(), // artist, genre, tutorial, editorial
  tags: text("tags").array(), // ["jazz", "vinyl", "beginner-friendly"]
  intro: text("intro").notNull(), // rich text/markdown intro
  sections: jsonb("sections"), // array of {heading, description, episodeId}
  coverImageUrl: text("cover_image_url"),
  status: text("status").notNull().default("published"), // draft, published, featured
  isFeatured: boolean("is_featured").default(false),
  viewCount: integer("view_count").default(0),
  publishedAt: timestamp("published_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Hero Banners - Seasonal homepage banners
export const heroBanners = pgTable("hero_banners", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  subtitle: text("subtitle"), // Optional subtitle
  imageUrl: text("image_url").notNull(), // Banner image URL
  overlayText: text("overlay_text"), // Live metadata template
  isActive: boolean("is_active").default(false),
  displayOrder: integer("display_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// Mix Submissions - Community submissions with timestamp-based approval system
export const mixSubmissions = pgTable("mix_submissions", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(), // Submitter name (artist)
  handle: text("handle"), // Optional @username - triggers contributor auto-provisioning
  contributorId: integer("contributor_id"), // Links to contributors.id
  title: text("title").notNull(), // Mix title  
  genre: text("genre").notNull(),
  about: text("about"), // Description - now optional
  url: text("url").notNull(), // SoundCloud, Mixcloud, Audio.com URL (source_url)
  metadata: jsonb("metadata"), // Enhanced metadata from APIs
  status: text("status").notNull().default("pending"), // pending, approved, featured, rejected
  
  // TIMESTAMP-BASED APPROVAL SYSTEM (source of truth)
  approved_at: timestamp("approved_at"), // null = not approved, timestamp = approved
  featured_at: timestamp("featured_at"), // null = not featured, timestamp = featured
  artwork_url: text("artwork_url"), // Final, absolute URL for card display
  platform: text("platform"), // "soundcloud" | "mixcloud" | "audiocom" | "file" | "spotify" | "apple" | "youtube"
  
  // REFERENCE-ONLY PLATFORM SUPPORT (Spotify, Apple Music, YouTube)
  playback_mode: text("playback_mode").default("stream"), // "embed" | "file" | "stream"
  is_radio_ingestable: boolean("is_radio_ingestable").default(true), // false for Spotify/Apple/YouTube
  requires_alternative: boolean("requires_alternative").default(false), // true for reference-only platforms
  radio_alt_url: text("radio_alt_url"), // Admin-provided alternative source URL (e.g., SoundCloud)
  radio_file_path: text("radio_file_path"), // Uploaded MP3/ZIP for radio
  rights_status: text("rights_status").default("unverified"), // "unverified" | "ok_to_stream"
  
  // LEGACY BOOLEAN FLAGS (kept for backward compatibility during migration)
  featured: boolean("featured").default(false), // Featured status for homepage
  approved: boolean("approved").default(false), // Approval status
  coverUrl: text("cover_url"), // SoundCloud/oEmbed artwork URL
  artUrl: text("art_url"), // Alternative artwork URL field
  source: text("source").default("url"), // "upload"|"soundcloud"|"mixcloud"|"url"
  sourceUrl: text("source_url"), // Original source URL
  filePath: text("file_path"), // Local file path for uploads
  fileName: text("file_name"), // Original filename
  
  // ROUTING FLAGS - Control where approved mixes go
  featureOnSite: boolean("feature_on_site").default(true), // Show on website pages/cards
  pushToAzura: boolean("push_to_azura").default(false), // Send to AzuraCast library
  targetPlaylist: text("target_playlist").default("General Rotation"), // AzuraCast playlist
  airDate: timestamp("air_date"), // Optional: first play scheduling
  
  // AZURACAST TRACKING - Monitor upload progress
  azuraFilePath: text("azura_file_path"), // Path after SFTP upload
  azuraPlaylistId: text("azura_playlist_id"), // AzuraCast playlist ID
  
  // AUDIT TRAIL - Complete lifecycle tracking
  submittedAt: timestamp("submitted_at").defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"),
  notes: text("notes"),
  approvedAt: timestamp("approved_at_legacy"), // Legacy field (use approved_at instead)
  uploadedAt: timestamp("uploaded_at"), // SFTP completion
  rescannedAt: timestamp("rescanned_at"), // AzuraCast library rescan
  playlistLinkedAt: timestamp("playlist_linked_at"), // Added to playlist
  createdAt: timestamp("created_at").defaultNow(), // Creation timestamp
});

// Episode Submissions - Resident-created pre-recorded episodes
export const episodeSubmissions = pgTable("episode_submissions", {
  id: serial("id").primaryKey(),
  
  // Resident information
  residentId: integer("resident_id").references(() => residents.id), // set for the resident login
  residentName: text("resident_name").notNull(), // Host name as credited, kept if the account is removed
  submittedBy: integer("submitted_by").references(() => admins.id), // set for staff-account DJs
  showId: integer("show_id").references(() => shows.id),
  broadcastDate: timestamp("broadcast_date"), // the date the host is making it for
  format: text("format").notNull().default("prerecorded"), // prerecorded | live
  
  // Episode metadata
  title: text("title").notNull(),
  description: text("description"),
  showNotes: text("show_notes"), // Extended show notes/tracklist
  seriesTitle: text("series_title"), // e.g., "Late Night Sessions"
  episodeNumber: integer("episode_number"),
  genre: text("genre").notNull(),
  tags: text("tags").array(), // ["house", "techno", "mix"]
  
  // Audio file information
  audioFilePath: text("audio_file_path"), // empty until uploaded (live shows record afterwards)
  audioFileName: text("audio_file_name"),
  audioFileSize: integer("audio_file_size"), // in bytes
  duration: integer("duration"), // in seconds (can be extracted from MP3)
  
  // Artwork
  coverArtPath: text("cover_art_path"), // Path to uploaded cover art
  coverArtUrl: text("cover_art_url"), // URL if from external source
  
  // Credits and permissions
  guests: text("guests").array(),
  tracklist: jsonb("tracklist"), // [{ time, artist, title }]
  artworkCredit: text("artwork_credit"),
  rightsNotes: text("rights_notes"), // permissions for music, interviews and artwork
  rightsConfirmed: boolean("rights_confirmed").notNull().default(false),

  // Three separate facts: approved (status), played (airedAt), public (archiveEpisodeId)
  status: text("status").notNull().default("pending"), // draft, pending, changes-requested, approved, rejected, scheduled, aired
  feedback: text("feedback"), // what the producer asked to change
  airedConfirmedBy: text("aired_confirmed_by"),
  transferError: text("transfer_error"),
  azuracastMediaPath: text("azuracast_media_path"),
  archiveEpisodeId: integer("archive_episode_id"),
  submittedAt: timestamp("submitted_at").defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"), // Admin username
  adminNotes: text("admin_notes"), // Private notes for admin team
  rejectionReason: text("rejection_reason"), // Feedback if rejected
  
  // Scheduling information
  scheduledAirDate: timestamp("scheduled_air_date"), // When episode will air
  airedAt: timestamp("aired_at"), // Actual air timestamp
  
  // AzuraCast integration
  azuracastFileId: text("azuracast_file_id"), // AzuraCast media ID after upload
  azuracastPlaylistId: text("azuracast_playlist_id"),
  uploadedToAzuracastAt: timestamp("uploaded_to_azuracast_at"),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Playlist Submissions - Community curated playlists (Spotify, Apple Music, etc.)
export const playlistSubmissions = pgTable("playlist_submissions", {
  id: serial("id").primaryKey(),
  
  // Curator information
  curatorName: text("curator_name").notNull(), // Person who curated the playlist
  curatorEmail: text("curator_email"), // Optional contact
  handle: text("handle"), // Optional @username - triggers contributor auto-provisioning
  contributorId: integer("contributor_id"), // Links to contributors.id
  
  // Playlist metadata
  title: text("title").notNull(), // Playlist title
  description: text("description"), // Description of the playlist
  playlistUrl: text("playlist_url").notNull(), // Spotify/Apple Music/YouTube playlist URL
  artworkUrl: text("artwork_url"), // Optional custom artwork override
  tags: text("tags").array(), // ["chill", "house", "90s"]
  
  // oEmbed metadata cache (fetched from platform)
  metadata: jsonb("metadata"), // Cached oEmbed response: {provider, thumbnail, trackCount, duration, etc}
  platform: text("platform"), // "spotify" | "apple_music" | "youtube"
  trackCount: integer("track_count"), // Number of tracks (from oEmbed if available)
  
  // Status management (timestamp-based like mixes)
  status: text("status").notNull().default("pending"), // pending, approved, featured, rejected
  approvedAt: timestamp("approved_at"), // null = not approved, timestamp = approved
  featuredAt: timestamp("featured_at"), // null = not featured, timestamp = featured
  
  // Like system
  likes: integer("likes").default(0), // Like count
  
  // Editor notes and moderation
  editorNotes: text("editor_notes"), // Internal notes for editors
  reviewedBy: text("reviewed_by"), // Admin username who reviewed
  reviewedAt: timestamp("reviewed_at"),
  rejectionReason: text("rejection_reason"), // Feedback if rejected
  
  // Audit trail
  submittedAt: timestamp("submitted_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Schedule - Upcoming and past shows
export const schedule = pgTable("schedule", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  hostName: text("host_name").notNull(),
  description: text("description"),
  scheduledAt: timestamp("scheduled_at").notNull(),
  duration: integer("duration").notNull(), // in minutes
  episodeId: integer("episode_id").references(() => episodes.id),
  residentId: integer("resident_id").references(() => residents.id), // Link to resident DJ
  showId: integer("show_id").references(() => shows.id),
  submissionId: integer("submission_id"), // the recording or programme notes for this slot
  format: text("format").default("prerecorded"), // prerecorded | live
  isLive: boolean("is_live").default(false),
  isRecurring: boolean("is_recurring").default(false),
  recurrencePattern: text("recurrence_pattern"), // "weekly", "monthly", etc.
  artworkUrl: text("artwork_url"),
  status: text("status").notNull().default("scheduled"), // scheduled, live, completed, cancelled
  liveStatus: text("live_status").default("scheduled"), // scheduled, live, completed, offline
  streamingCredentials: jsonb("streaming_credentials"), // Resident-specific stream info
  createdAt: timestamp("created_at").defaultNow(),
});

// Resident Applications - DJ/Host applications from Google Forms
export const residentApplications = pgTable("resident_applications", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  alias: text("alias").notNull(), // DJ/Artist alias
  email: text("email").notNull(),
  phone: text("phone"),
  location: text("location"),
  experience: text("experience"), // Years or description
  genre: text("genre"), // Primary genre/style
  bio: text("bio"), // Tell us about yourself
  mixUrl: text("mix_url"), // Portfolio/mix submission URL
  socialLinks: jsonb("social_links"), // Instagram, SoundCloud, etc.
  availability: text("availability"), // When can you host shows
  showConcept: text("show_concept"), // What kind of show would you want to do
  equipment: text("equipment"), // What equipment do you have
  additionalInfo: text("additional_info"), // Anything else to share
  
  // Google Forms integration
  googleFormResponseId: text("google_form_response_id"), // Original form submission ID
  googleSheetRowNumber: integer("google_sheet_row_number"), // Row in the sheet
  
  // Application status management
  status: text("status").notNull().default("submitted"), // submitted, under_review, approved, rejected, on_hold
  reviewStage: text("review_stage").default("initial"), // initial, interview, trial, final
  priority: text("priority").default("normal"), // low, normal, high, urgent
  
  // Review process
  submittedAt: timestamp("submitted_at").defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"),
  reviewNotes: text("review_notes"), // Internal admin notes
  interviewScheduled: timestamp("interview_scheduled"),
  trialShowDate: timestamp("trial_show_date"),
  approvalDate: timestamp("approval_date"),
  
  // Resident status (once approved)
  isActiveResident: boolean("is_active_resident").default(false),
  showSlot: text("show_slot"), // "Thursdays 8-10pm" etc.
  onboardingCompleted: boolean("onboarding_completed").default(false),
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Admin & System Tables
// ====================

export const admins = pgTable("admins", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("admin"), // editorial access: viewer, contributor, editor, admin
  radioRole: text("radio_role"), // producer | dj, held alongside the editorial role
  createdAt: timestamp("created_at").defaultNow(),
  // Public identity, shown with bylines
  displayName: text("display_name"),
  bio: text("bio"),
  avatarUrl: text("avatar_url"),
  // Private account details, never sent to readers
  email: text("email"),
  active: boolean("active").notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(0), // bumped to sign an account out everywhere
  // The DJ profile this account signs in for. Deleting a profile never deletes the account.
  residentId: integer("resident_id").unique().references((): AnyPgColumn => residents.id, { onDelete: "set null" }),
});

// One-time links for first-time password setup and resets. Only a hash of the link's secret is stored.
export const staffTokens = pgTable("staff_tokens", {
  id: serial("id").primaryKey(),
  adminId: integer("admin_id").notNull().references(() => admins.id),
  tokenHash: text("token_hash").notNull().unique(),
  purpose: text("purpose").notNull(), // invite | reset
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// System Settings - Configuration for integrations
export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(), // e.g., "azuracast_api_key", "azuracast_station_id"
  value: text("value").notNull(),
  description: text("description"), // What this setting is for
  isSecret: boolean("is_secret").default(false), // Mask in UI if true
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Residents - DJs/Hosts with streaming access
export const residents = pgTable("residents", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  displayName: text("display_name").notNull(), // Show name / DJ name
  email: text("email"),
  bio: text("bio"),
  avatarUrl: text("avatar_url"),
  
  // AzuraCast streaming credentials
  azuracastUsername: text("azuracast_username").notNull().unique(),
  azuracastPassword: text("azuracast_password").notNull(),
  mountPoint: text("mount_point").notNull(), // e.g., "/live/dj1"
  azuracastStreamerId: integer("azuracast_streamer_id"), // ID from AzuraCast API (if auto-created)
  azuracastAutoCreated: boolean("azuracast_auto_created").default(false), // Track if account was created via API
  
  // Status & permissions
  isActive: boolean("is_active").default(true),
  canGoLive: boolean("can_go_live").default(true),
  
  // Metadata
  showTitle: text("show_title"), // Their regular show name
  showDescription: text("show_description"),
  genres: text("genres").array(),
  socialLinks: jsonb("social_links"), // {instagram: "@...", soundcloud: "..."}
  
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Contributors - Community members who submit content
// ===================================================
export const contributors = pgTable("contributors", {
  id: serial("id").primaryKey(),
  handle: text("handle").notNull().unique(),     // @username format (stored without @)
  displayName: text("display_name").notNull(),   // Full name
  email: text("email"),                          // Optional contact
  socialHandle: text("social_handle"),           // Instagram/Twitter
  bio: text("bio"),                              // Short bio
  avatarUrl: text("avatar_url"),                 // Profile picture
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertContributorSchema = createInsertSchema(contributors).omit({
  id: true,
  createdAt: true,
});
export type InsertContributor = z.infer<typeof insertContributorSchema>;
export type Contributor = typeof contributors.$inferSelect;

// Albums of the Month Feature
// ============================

// Community album suggestions
export const albumSuggestions = pgTable("album_suggestions", {
  id: serial("id").primaryKey(),
  suggestedBy: text("suggested_by").notNull(), // Username (before user system)
  musicbrainzId: text("musicbrainz_id"), // Cached MusicBrainz release ID
  releaseGroupId: text("release_group_id"), // MusicBrainz release-group ID
  artist: text("artist").notNull(),
  title: text("title").notNull(),
  releaseYear: integer("release_year"), // Optional release year
  reason: text("reason"), // Why this album should be featured
  coverArtUrl: text("cover_art_url"), // Cached from MusicBrainz (highest-rated)
  spotifyUrl: text("spotify_url"), // Spotify album URL for listening
  status: text("status").notNull().default("pending"), // pending, accepted, rejected
  createdAt: timestamp("created_at").defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: text("reviewed_by"),
});

// Editor votes on suggestions (consensus system)
export const albumVotes = pgTable("album_votes", {
  id: serial("id").primaryKey(),
  suggestionId: integer("suggestion_id").references(() => albumSuggestions.id).notNull(),
  voterUsername: text("voter_username").notNull(),
  value: integer("value").notNull(), // +1 or -1
  createdAt: timestamp("created_at").defaultNow(),
});

// Published monthly album picks
export const albumPicks = pgTable("album_picks", {
  id: serial("id").primaryKey(),
  month: text("month").notNull().unique(), // "2025-10" for monthly, "2025-EOY" for year-end
  title: text("title").notNull(), // "October 2025 Albums" or "Top 10 Albums of 2025"
  description: text("description"),
  listType: text("list_type").notNull().default("monthly"), // "monthly" or "yearly" (year-end list)
  introText: text("intro_text"), // Editorial intro for scroll story (year-end lists)
  outroText: text("outro_text"), // Closing message for scroll story (year-end lists)
  createdBy: text("created_by").notNull(),
  publishedAt: timestamp("published_at"),
  isPublished: boolean("is_published").default(false),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Individual albums in a published pick
export const albumPickItems = pgTable("album_pick_items", {
  id: serial("id").primaryKey(),
  pickId: integer("pick_id").references(() => albumPicks.id).notNull(),
  suggestionId: integer("suggestion_id").references(() => albumSuggestions.id).notNull(),
  rank: integer("rank").notNull(), // 1-10 for ordering
  blurb: text("blurb"), // Editor's short note about this pick
  writeUp: text("write_up"), // Extended editorial review (for year-end scroll story)
  standoutTracks: text("standout_tracks").array(), // ["Track 1", "Track 2", ...]
  label: text("label"), // Record label
  releaseDate: text("release_date"), // ISO date format "2025-03-15"
  accentColor: text("accent_color"), // Hex color for theming (e.g., "#667EEA")
  tags: text("tags").array(), // ["experimental", "shoegaze"]
  spotifyUrl: text("spotify_url"),
  appleMusicUrl: text("apple_music_url"),
  bandcampUrl: text("bandcamp_url"),
  addedBy: text("added_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Discussion notes on suggestions
export const albumSuggestionNotes = pgTable("album_suggestion_notes", {
  id: serial("id").primaryKey(),
  suggestionId: integer("suggestion_id").references(() => albumSuggestions.id).notNull(),
  authorUsername: text("author_username").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const currentPlayback = pgTable("current_playback", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  artist: text("artist"),
  artwork: text("artwork"),
  episodeId: integer("episode_id").references(() => episodes.id),
  mixId: integer("mix_id").references(() => mixSubmissions.id),
  trackUrl: text("track_url"),
  startTime: timestamp("start_time").defaultNow(),
  isLive: boolean("is_live").default(true),
});

// Stream Status
export const streamStatus = pgTable("stream_status", {
  id: serial("id").primaryKey(),
  isLive: boolean("is_live").default(false),
  listenerCount: integer("listener_count").default(0),
  currentShow: text("current_show"),
  lastChecked: timestamp("last_checked").defaultNow(),
});

// Editorial Production Tables
// ============================

// Editorial Projects - Magazine-style content with workflow
export const editorialProjects = pgTable("editorial_projects", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  type: text("type").notNull(), // photoshoot, interview, essay, community-spotlight
  // status: see shared/workflow.ts
  status: text("status").notNull().default("planning"),
  description: text("description"),
  content: text("content"), // HTML from rich text editor
  coverImage: text("cover_image"),
  images: text("images").array(), // Gallery images (for photoshoots)
  layoutStyle: text("layout_style"), // vertical-scroll, grid, masonry, coverflow

  // SEO / publishing
  slug: text("slug"), // clean URL (auto-generated from title, editable)
  metaTitle: text("meta_title"), // SEO title override
  metaDescription: text("meta_description"), // SEO meta description
  ogImage: text("og_image"), // Open Graph image (can differ from coverImage)
  scheduledAt: timestamp("scheduled_at"), // future publish datetime
  license: text("license").default("all-rights-reserved"), // CC BY, CC BY-NC, all-rights-reserved

  // Analytics
  readingTime: integer("reading_time"), // minutes — auto-calculated server-side
  wordCount: integer("word_count"), // auto-calculated server-side
  viewCount: integer("view_count").default(0),

  // Interview-specific
  interviewee: text("interviewee"),
  intervieweeRole: text("interviewee_role"),
  intervieweeImage: text("interviewee_image"),

  // Essay-specific
  author: text("author"),
  authorBio: text("author_bio"),
  authorImage: text("author_image"),
  coAuthors: text("co_authors").array(), // additional bylines

  // External link support (for Substack, Medium, etc.)
  externalUrl: text("external_url"),
  externalType: text("external_type"), // substack, medium, other

  // Featured embed (SoundCloud, Spotify, Bandcamp, YouTube)
  featuredEmbed: jsonb("featured_embed"), // {type, url, title, artist, artwork, scraped}

  // Workflow
  assignedTo: text("assigned_to"), // username; free text on projects assigned before accounts
  assigneeId: integer("assignee_id"), // admins.id of the person responsible
  version: integer("version").notNull().default(1), // refuses saves made from an older copy
  updatedBy: text("updated_by"), // username behind the latest change, named in conflict notices
  submittedAt: timestamp("submitted_at"), // when last sent for review
  reviewFeedback: jsonb("review_feedback"), // [{by, at, message}] shown to the writer, never to readers
  dueDate: timestamp("due_date"),
  tags: text("tags").array(),

  // Copy editing
  copyEditedBy: text("copy_edited_by"),
  copyEditedAt: timestamp("copy_edited_at"),

  // Internal admin-only fields (never exposed to public frontend)
  editorialNotes: text("editorial_notes"),
  factChecked: boolean("fact_checked").default(false),
  legalCleared: boolean("legal_cleared").default(false),

  // Related content (array of editorial_project IDs)
  relatedProjectIds: integer("related_project_ids").array(),

  // Related music content — [{type:'mix'|'episode'|'album', id, title, coverImage?}]
  relatedMedia: jsonb("related_media"),

  // Per-image captions and alt text: { [imageUrl]: { caption, altText } }
  imageCaptions: jsonb("image_captions"),

  // Credits (for photoshoots)
  credits: jsonb("credits"), // {photographer, stylist, mua, wardrobe, location}

  // Spotlight loop (no FK — avoids forward-reference issues)
  sourceSubmissionId: integer("source_submission_id"),
  magazineContentId: integer("magazine_content_id"),

  // Metadata
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  publishedAt: timestamp("published_at"),
});

// Editorial revision history — one row per save
export const editorialRevisions = pgTable("editorial_revisions", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  label: text("label"), // "Auto-save", "Before publish", or manual label
  content: text("content"), // HTML snapshot
  formSnapshot: jsonb("form_snapshot"), // full project form state at save time
  savedBy: text("saved_by"),
  savedAt: timestamp("saved_at").defaultNow(),
});

// Editorial Media Library - Centralized asset management
export const editorialMedia = pgTable("editorial_media", {
  id: serial("id").primaryKey(),
  filename: text("filename").notNull(),
  url: text("url").notNull(),
  thumbnailUrl: text("thumbnail_url"),
  type: text("type").notNull(), // image, video
  size: integer("size"), // bytes
  caption: text("caption"),
  altText: text("alt_text"),
  projectId: integer("project_id"), // optional link to a project
  uploadedAt: timestamp("uploaded_at").defaultNow(),
  uploadedBy: text("uploaded_by"),
  tags: text("tags").array(),
});

// Content Mapping - Visual homepage slot assignments
export const contentMapping = pgTable("content_mapping", {
  id: serial("id").primaryKey(),
  slotId: text("slot_id").notNull().unique(), // editorial-hero, radio-hero, featured-editorial-1, etc.
  contentType: text("content_type"), // photoshoot, interview, essay, episode, mix
  contentId: integer("content_id"),
  updatedAt: timestamp("updated_at").defaultNow(),
  updatedBy: text("updated_by"),
});

// Insert Schemas
// =============

export const insertEditorialProjectSchema = createInsertSchema(editorialProjects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  publishedAt: true,
});

export const insertEditorialRevisionSchema = createInsertSchema(editorialRevisions).omit({
  id: true,
  savedAt: true,
});

export const insertEditorialMediaSchema = createInsertSchema(editorialMedia).omit({
  id: true,
  uploadedAt: true,
});

export const insertContentMappingSchema = createInsertSchema(contentMapping).omit({
  id: true,
  updatedAt: true,
});

export const insertShowSchema = createInsertSchema(shows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertEpisodeSchema = createInsertSchema(episodes).omit({
  id: true,
  createdAt: true,
  viewCount: true,
});

export const insertGuideSchema = createInsertSchema(guides).omit({
  id: true,
  publishedAt: true,
  updatedAt: true,
  viewCount: true,
});

export const insertHeroBannerSchema = createInsertSchema(heroBanners).omit({
  id: true,
  createdAt: true,
});

export const insertMixSubmissionSchema = createInsertSchema(mixSubmissions).omit({
  id: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedBy: true,
  status: true,
});

export const insertEpisodeSubmissionSchema = createInsertSchema(episodeSubmissions).omit({
  id: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedBy: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPlaylistSubmissionSchema = createInsertSchema(playlistSubmissions).omit({
  id: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedBy: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  featuredAt: true,
  likes: true,
});

export const insertScheduleSchema = createInsertSchema(schedule).omit({
  id: true,
  createdAt: true,
});

export const insertResidentApplicationSchema = createInsertSchema(residentApplications).omit({
  id: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedBy: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCurrentPlaybackSchema = createInsertSchema(currentPlayback).omit({
  id: true,
  startTime: true,
});

export const insertAdminSchema = createInsertSchema(admins).omit({
  id: true,
  createdAt: true,
});

export const insertSettingsSchema = createInsertSchema(settings).omit({
  id: true,
  updatedAt: true,
});

export const insertResidentSchema = createInsertSchema(residents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  azuracastStreamerId: true, // Set by API after creation
  azuracastAutoCreated: true, // Set automatically
});

export const insertAlbumSuggestionSchema = createInsertSchema(albumSuggestions).omit({
  id: true,
  createdAt: true,
  reviewedAt: true,
  reviewedBy: true,
  status: true,
  musicbrainzId: true,
  releaseGroupId: true,
  coverArtUrl: true,
});

export const insertAlbumVoteSchema = createInsertSchema(albumVotes).omit({
  id: true,
  createdAt: true,
});

export const insertAlbumPickSchema = createInsertSchema(albumPicks).omit({
  id: true,
  createdAt: true,
  publishedAt: true,
  isPublished: true,
});

export const insertAlbumPickItemSchema = createInsertSchema(albumPickItems).omit({
  id: true,
  createdAt: true,
});

export const insertAlbumSuggestionNoteSchema = createInsertSchema(albumSuggestionNotes).omit({
  id: true,
  createdAt: true,
});

// Type exports  
export type Show = typeof shows.$inferSelect;
export type Episode = typeof episodes.$inferSelect;
export type Guide = typeof guides.$inferSelect;
export type HeroBanner = typeof heroBanners.$inferSelect;
export type MixSubmission = typeof mixSubmissions.$inferSelect;
export type EpisodeSubmission = typeof episodeSubmissions.$inferSelect;
export type PlaylistSubmission = typeof playlistSubmissions.$inferSelect;
export type Schedule = typeof schedule.$inferSelect;
export type ResidentApplication = typeof residentApplications.$inferSelect;
export type Admin = typeof admins.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Resident = typeof residents.$inferSelect;
export type CurrentPlayback = typeof currentPlayback.$inferSelect;
export type StreamStatus = typeof streamStatus.$inferSelect;
export type AlbumSuggestion = typeof albumSuggestions.$inferSelect;
export type AlbumVote = typeof albumVotes.$inferSelect;
export type AlbumPick = typeof albumPicks.$inferSelect;
export type AlbumPickItem = typeof albumPickItems.$inferSelect;
export type AlbumSuggestionNote = typeof albumSuggestionNotes.$inferSelect;
export type EditorialProject = typeof editorialProjects.$inferSelect;
export type EditorialMedia = typeof editorialMedia.$inferSelect;
export type ContentMapping = typeof contentMapping.$inferSelect;

export type InsertShow = z.infer<typeof insertShowSchema>;
export type InsertEpisode = z.infer<typeof insertEpisodeSchema>;
export type InsertGuide = z.infer<typeof insertGuideSchema>;
export type InsertHeroBanner = z.infer<typeof insertHeroBannerSchema>;
export type InsertMixSubmission = z.infer<typeof insertMixSubmissionSchema>;
export type InsertEpisodeSubmission = z.infer<typeof insertEpisodeSubmissionSchema>;
export type InsertPlaylistSubmission = z.infer<typeof insertPlaylistSubmissionSchema>;
export type InsertSchedule = z.infer<typeof insertScheduleSchema>;
export type InsertResidentApplication = z.infer<typeof insertResidentApplicationSchema>;
export type InsertAdmin = z.infer<typeof insertAdminSchema>;
export type InsertSettings = z.infer<typeof insertSettingsSchema>;
export type InsertResident = z.infer<typeof insertResidentSchema>;
export type InsertCurrentPlayback = z.infer<typeof insertCurrentPlaybackSchema>;
export type InsertAlbumSuggestion = z.infer<typeof insertAlbumSuggestionSchema>;
export type InsertAlbumVote = z.infer<typeof insertAlbumVoteSchema>;
export type InsertAlbumPick = z.infer<typeof insertAlbumPickSchema>;
export type InsertAlbumPickItem = z.infer<typeof insertAlbumPickItemSchema>;
export type InsertAlbumSuggestionNote = z.infer<typeof insertAlbumSuggestionNoteSchema>;
export type InsertEditorialProject = z.infer<typeof insertEditorialProjectSchema>;
export type InsertEditorialMedia = z.infer<typeof insertEditorialMediaSchema>;
export type InsertContentMapping = z.infer<typeof insertContentMappingSchema>;

// =================
// UNIFIED CONTENT ITEM TYPES - For /community unified gallery
// =================

// Base fields common to all content types
export interface ContentItemBase {
  id: number;
  title: string;
  artworkUrl?: string | null;
  genre?: string | null;
  submittedAt?: Date | string | null;
  createdAt?: Date | string | null;
  isFeatured?: boolean;
  url?: string | null;
  // Optional cross-type display fields — present on at least one subtype
  description?: string | null;
  curatorName?: string | null;
  hostName?: string | null;
  handle?: string | null;
}

// Mix content type (from mixSubmissions)
export interface MixContentItem extends ContentItemBase {
  type: 'mix';
  name: string; // Artist/submitter name
  handle?: string | null; // Contributor handle for profile link
  about?: string | null;
  platform?: string | null;
  status?: string;
  approved_at?: Date | null;
  featured_at?: Date | null;
}

// Episode content type (from episodes)
export interface EpisodeContentItem extends ContentItemBase {
  type: 'episode';
  hostName: string;
  description?: string | null;
  seriesTitle?: string | null;
  episodeNumber?: number | null;
  airDate: Date;
  duration: number;
  audioUrl: string;
  tracklist?: string | null;
  tags?: string[] | null;
  status: string;
  isLive?: boolean;
  viewCount?: number;
}

// Art content type (future: visual art, photography, etc.)
export interface ArtContentItem extends ContentItemBase {
  type: 'art';
  artistName: string;
  description?: string | null;
  medium?: string | null;
  tags?: string[] | null;
  imageUrl: string;
  status?: string;
}

// Playlist content type (future: curated playlists)
export interface PlaylistContentItem extends ContentItemBase {
  type: 'playlist';
  curatorName: string;
  handle?: string | null; // Contributor handle for profile link
  description?: string | null;
  trackCount?: number;
  tags?: string[] | null;
  status?: string;
  playlistUrl: string;
}

// Union type for all content items
export type ContentItem =
  | MixContentItem
  | EpisodeContentItem
  | ArtContentItem
  | PlaylistContentItem;

// Type guard functions for discriminating content types
export function isMixContent(item: ContentItem): item is MixContentItem {
  return item.type === 'mix';
}

export function isEpisodeContent(item: ContentItem): item is EpisodeContentItem {
  return item.type === 'episode';
}

export function isArtContent(item: ContentItem): item is ArtContentItem {
  return item.type === 'art';
}

export function isPlaylistContent(item: ContentItem): item is PlaylistContentItem {
  return item.type === 'playlist';
}

// ─── MAGAZINE TABLES ──────────────────────────────────────────────────────────
// Merged from magazine-mockup. Powers the editorial CMS, issues, open calls,
// homepage curation, and editorial pitching workflow.

// Open Calls — themed submission drives
export const openCalls = pgTable("open_calls", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description").notNull(),
  guidelines: text("guidelines"),
  targetDate: timestamp("target_date"),
  status: text("status").notNull().default("draft"), // 'draft' | 'active' | 'closed'
  coverImageUrl: text("cover_image_url"),
  createdAt: timestamp("created_at").defaultNow(),
  publishedAt: timestamp("published_at"),
});

// Editorial Content — full magazine articles with block-based sections
export const magazineContent = pgTable("magazine_content", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  excerpt: text("excerpt"),
  body: text("body"),
  authors: text("authors").array().default([]),
  coverImageUrl: text("cover_image_url"),
  videoUrl: text("video_url"),
  status: text("status").notNull().default("draft"),
  templateType: text("template_type"),               // 'article' | 'interview' | 'photo_essay' | 'playlist' | 'video' | 'pdf'
  tier: text("tier").default("web_exclusive"),        // 'issue' | 'web_exclusive' | 'community'
  editorialCategory: text("editorial_category"),      // 'essay' | 'review' | 'profile' | 'feature' | 'interview' | 'art'
  sections: jsonb("sections"),                        // Array of editorial block objects
  externalUrl: text("external_url"),
  pdfUrl: text("pdf_url"),
  artistCredit: text("artist_credit"),
  credits: text("credits"),
  gallery: text("gallery"),                           // JSON [{src, caption, credit, alt}]
  files: text("files").array().default([]),
  embedUrl: text("embed_url"),
  featuredRank: integer("featured_rank"),
  isHero: boolean("is_hero").default(false),
  issueId: integer("issue_id"),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Magazine Issues — curated collections / season volumes
export const magazineIssues = pgTable("magazine_issues", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  season: text("season"),
  editorialIntro: text("editorial_intro"),
  coverImageUrl: text("cover_image_url"),
  pdfUrl: text("pdf_url"),
  status: text("status").notNull().default("draft"),
  featured: boolean("featured").default(false),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Issue Contents — many-to-many: which articles belong to which issue
export const magazineIssueContents = pgTable("magazine_issue_contents", {
  id: serial("id").primaryKey(),
  issueId: integer("issue_id").references(() => magazineIssues.id).notNull(),
  contentId: integer("content_id").references(() => magazineContent.id).notNull(),
  position: integer("position").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

// Features — homepage curation slots for editorial content
export const magazineFeatures = pgTable("magazine_features", {
  id: serial("id").primaryKey(),
  entityType: text("entity_type").notNull(), // 'content' | 'issue'
  entityId: text("entity_id").notNull(),
  featureType: text("feature_type").notNull().default("main"), // 'hero' | 'main' | 'secondary'
  position: integer("position").default(0),
  isActive: boolean("is_active").default(true),
  activeFrom: timestamp("active_from"),
  activeUntil: timestamp("active_until"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Pitches — internal editorial planning (staff-only)
export const magazinePitches = pgTable("magazine_pitches", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  concept: text("concept").notNull(),
  targetLength: text("target_length"),
  targetDate: timestamp("target_date"),
  status: text("status").notNull().default("idea"), // 'idea' | 'in_progress' | 'published' | 'dropped'
  assignedToContributorId: integer("assigned_to_contributor_id").references(() => contributors.id),
  createdBy: text("created_by").notNull(),
  notes: text("notes"),
  contentId: integer("content_id").references(() => magazineContent.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Magazine Community Submissions — editorial-track community content
export const magazineSubmissions = pgTable("magazine_submissions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  submitterHandle: text("submitter_handle").notNull(),
  submitterEmail: text("submitter_email"),
  socialHandle: text("social_handle"),
  contributorId: integer("contributor_id").references(() => contributors.id),
  category: text("category").notNull(),
  contentType: text("content_type").notNull().default("text"),
  status: text("status").notNull().default("pending"),
  files: text("files").array().default([]),
  collaborationLinks: text("collaboration_links").array().default([]),
  externalUrl: text("external_url"),
  embedPlatform: text("embed_platform"),
  embedUrl: text("embed_url"),
  coverImageUrl: text("cover_image_url"),
  editorialStatus: text("editorial_status").default("pending"),
  feedbackNotes: text("feedback_notes"),
  isCommunityVoice: boolean("is_community_voice").default(false),
  section: text("section").default("community"),
  contentUID: text("content_uid").unique(),
  openCallId: integer("open_call_id").references(() => openCalls.id),
  likes: integer("likes").default(0),
  reviewedBy: text("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Insert/select types for magazine tables
export const insertMagazineContentSchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  excerpt: z.string().optional(),
  body: z.string().optional(),
  authors: z.array(z.string()).optional(),
  coverImageUrl: z.string().optional(),
  status: z.enum(["draft", "published"]).default("draft"),
  templateType: z.string().optional(),
  tier: z.string().optional(),
  editorialCategory: z.string().optional(),
  sections: z.any().optional(),
  issueId: z.number().optional(),
});

export const insertMagazineIssueSchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().optional(),
  season: z.string().optional(),
  editorialIntro: z.string().optional(),
  coverImageUrl: z.string().optional(),
  status: z.enum(["draft", "published"]).default("draft"),
});

export const insertOpenCallSchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  guidelines: z.string().optional(),
  targetDate: z.string().optional(),
  status: z.enum(["draft", "active", "closed"]).default("draft"),
  coverImageUrl: z.string().optional(),
});

export const insertMagazineSubmissionSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  submitterHandle: z.string().min(1),
  submitterEmail: z.string().email().optional(),
  socialHandle: z.string().optional(),
  category: z.string().min(1),
  contentType: z.string().default("text"),
  files: z.array(z.string()).optional(),
  collaborationLinks: z.array(z.string()).optional(),
  externalUrl: z.string().optional(),
  openCallId: z.number().optional(),
});

export type MagazineContent    = typeof magazineContent.$inferSelect;
export type MagazineIssue      = typeof magazineIssues.$inferSelect;
export type OpenCall           = typeof openCalls.$inferSelect;
export type MagazinePitch      = typeof magazinePitches.$inferSelect;
export type MagazineSubmission = typeof magazineSubmissions.$inferSelect;

// ─── EDITORIAL BLOCK TYPES (magazine block-renderer) ──────────────────────────

export type TemplateType = 'article' | 'interview' | 'photo_essay' | 'playlist' | 'video' | 'pdf';

export interface TextBlock {
  _type: 'text';
  id: string;
  content: string;
}

export interface ImageBlock {
  _type: 'image';
  id: string;
  src: string;
  alt?: string;
  caption?: string;
  credit?: string;
}

export interface ImageRowBlock {
  _type: 'imageRow';
  id: string;
  images: Array<{ src: string; alt?: string; caption?: string }>;
  layout: '2-up' | '3-up';
}

export interface PullQuoteBlock {
  _type: 'pullQuote';
  id: string;
  quote: string;
  attribution?: string;
}

export interface CalloutBlock {
  _type: 'callout';
  id: string;
  content: string;
  backgroundColor: string;
  textColor: string;
}

export interface EmbedBlock {
  _type: 'embed';
  id: string;
  url: string;
  embedHtml?: string;
  platform?: string;
}

export interface QABlock {
  _type: 'qa';
  id: string;
  questions: Array<{ question: string; answer: string }>;
}

export type EditorialSection =
  | TextBlock
  | ImageBlock
  | ImageRowBlock
  | PullQuoteBlock
  | CalloutBlock
  | EmbedBlock
  | QABlock;

// ─── FEATURED STORIES / RAW CONTENT ROW TYPES ─────────────────────────────────
// Used by FeaturedStories component and magazine-editorials page.

/** Flat content row shape returned by /api/features-with-content */
export interface RawContentRow {
  id: number | string;
  title: string;
  contentType?: string | null;
  videoUrl?: string | null;
  coverImageUrl?: string | null;
  excerpt?: string | null;
  authors?: string[] | null;
  status?: string | null;
  publishedAt?: string | Date | null;
  templateType?: string | null;
  slug?: string | null;
  /** Issue association — used by magazine-admin-issues to group content by issue */
  issueId?: number | string | null;
}

/** Feature with its associated content joined in — mirrors /api/features-with-content response */
export interface FeatureWithContent {
  feature: {
    id: number;
    entityType: string;
    entityId: string;
    featureType: 'hero' | 'main' | 'secondary';
    position: number;
    isActive: boolean;
    activeFrom?: Date | string | null;
    activeUntil?: Date | string | null;
  };
  content?: RawContentRow | null;
}

/** Alias — Submission maps to MagazineSubmission for backwards-compat imports */
export type Submission = MagazineSubmission;

/** Alias — Pitch maps to MagazinePitch for backwards-compat imports */
export type Pitch = MagazinePitch;

/** Alias — Issue maps to MagazineIssue for backwards-compat imports */
export type Issue = MagazineIssue;

/** insertPitchSchema — insert schema for magazine pitches */
export const insertPitchSchema = z.object({
  title: z.string().min(1),
  concept: z.string().min(1),
  targetLength: z.string().optional(),
  targetDate: z.date().optional(),
  status: z.enum(['idea', 'in_progress', 'published', 'dropped']).default('idea'),
  assignedToContributorId: z.number().optional(),
  createdBy: z.string().min(1),
  notes: z.string().optional(),
  contentId: z.number().optional(),
});

/**
 * Alias — Content maps to MagazineContent for backwards-compat imports.
 * Includes a `contentType` virtual field (mirrors `templateType`) so older
 * components that used the magazine-mockup-4 API shape still compile.
 */
export type Content = MagazineContent & { contentType?: string | null };

// ─── API RESPONSE TYPES ───────────────────────────────────────────────────────
export type ApiOk<T = void> = { ok: true; data: T };
export type ApiError = { ok: false; error: string; code?: string };
export type ApiResult<T = void> = ApiOk<T> | ApiError;

export class ErrorWithCode extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'ErrorWithCode';
  }
}

// ─── COMMUNITY / PUBLIC USER SYSTEM ───────────────────────────────────────────

export const users = pgTable("users", {
  id:            serial("id").primaryKey(),
  email:         text("email").notNull().unique(),
  passwordHash:  text("password_hash").notNull(),
  handle:        text("handle").notNull().unique(),       // @handle, URL-safe
  displayName:   text("display_name").notNull(),
  role:          text("role").notNull().default("member"), // member | moderator
  emailVerified: boolean("email_verified").default(false),
  createdAt:     timestamp("created_at").defaultNow(),
  updatedAt:     timestamp("updated_at").defaultNow(),
});

export const userProfiles = pgTable("user_profiles", {
  id:           serial("id").primaryKey(),
  userId:       integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
  bio:          text("bio"),
  avatarUrl:    text("avatar_url"),
  avatarStatus: text("avatar_status").default("none"), // none | pending | approved | rejected
  links:        jsonb("links").default([]),             // [{label, url}]
  isPublic:     boolean("is_public").default(true),
  updatedAt:    timestamp("updated_at").defaultNow(),
});

export const userAlbums = pgTable("user_albums", {
  id:       serial("id").primaryKey(),
  userId:   integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  rank:     integer("rank").notNull(),                  // 1-5
  mbId:     text("mb_id").notNull(),                   // MusicBrainz release id
  title:    text("title").notNull(),
  artist:   text("artist").notNull(),
  year:     text("year"),
  coverUrl: text("cover_url"),
});

export const userContributions = pgTable("user_contributions", {
  id:          serial("id").primaryKey(),
  userId:      integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  type:        text("type").notNull(),                  // Article | Mix | Interview | Feature | Photo essay
  title:       text("title").notNull(),
  url:         text("url"),
  isExternal:  boolean("is_external").default(false),
  publishedAt: timestamp("published_at"),
  status:      text("status").notNull().default("pending"), // pending | approved | rejected
  approvedBy:  text("approved_by"),
  approvedAt:  timestamp("approved_at"),
  createdAt:   timestamp("created_at").defaultNow(),
});

export const insertUserSchema = z.object({
  email:       z.string().email(),
  password:    z.string().min(8),
  handle:      z.string().min(2).max(32).regex(/^[a-zA-Z0-9_-]+$/),
  displayName: z.string().min(1).max(64),
});

export const insertUserContributionSchema = z.object({
  type:        z.enum(["Article", "Mix", "Interview", "Feature", "Photo essay"]),
  title:       z.string().min(1),
  url:         z.string().url().optional(),
  isExternal:  z.boolean().optional(),
  publishedAt: z.string().optional(),
});

export type User             = typeof users.$inferSelect;
export type UserProfile      = typeof userProfiles.$inferSelect;
export type UserAlbum        = typeof userAlbums.$inferSelect;
export type UserContribution = typeof userContributions.$inferSelect;


// In-app notices for staff. `emailedAt` stays empty until an email sender is configured.
export const staffNotifications = pgTable("staff_notifications", {
  id: serial("id").primaryKey(),
  adminId: integer("admin_id").notNull().references(() => admins.id),
  type: text("type").notNull(), // assigned | review | feedback | published, and radio equivalents
  message: text("message").notNull(),
  link: text("link"),
  readAt: timestamp("read_at"),
  emailedAt: timestamp("emailed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Which accounts host which programme
export const showHosts = pgTable("show_hosts", {
  id: serial("id").primaryKey(),
  showId: integer("show_id").notNull().references(() => shows.id),
  adminId: integer("admin_id").notNull().references(() => admins.id),
  createdAt: timestamp("created_at").defaultNow(),
});
