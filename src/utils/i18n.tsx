import React, { createContext, useContext, useState } from 'react';
import type { MatchPhase } from '../sim/types';

export type AppLanguage = 'en' | 'vi';

const DICT = {
  en: {
    // Nav
    nav_dashboard: 'Dashboard',
    nav_simulation: 'Match',
    nav_league: 'League',
    nav_training: 'Training',
    nav_models: 'Models',
    nav_analysis: 'Analysis',
    nav_experiments: 'Experiments',
    nav_replay: 'Replay',
    nav_settings: 'Settings',
    btn_live_match: 'Live match',
    btn_new_match: 'New match',
    btn_start_match: 'Start match',

    // Common
    cancel: 'Cancel',
    save: 'Save',
    delete: 'Delete',
    clear: 'Clear',
    refresh: 'Refresh',
    loading: 'Loading…',
    all: 'All',
    both_teams: 'Both teams',
    blue_only: 'Blue only',
    red_only: 'Red only',
    connecting: 'Connecting to local match engine…',

    // Match toolbar
    blue: 'Blue',
    red: 'Red',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop',
    reset: 'Reset',
    save_replay: 'Save replay',
    analyze: 'Analyze',
    focus_mode: 'Focus / Zoom',
    exit_focus: 'Exit focus',
    apply: 'Apply',
    law_clock: 'Law clock',
    real_time: 'Real watch',
    mute_audio: 'Mute audio',
    unmute_audio: 'Unmute audio',

    // Role notation & circle display
    circle_mode_jersey: 'Numbers',
    circle_mode_symbol: 'Symbols',
    line_links_toggle: 'Rank links',
    role_notation_title: 'Role notation',
    role_notation_en: 'EN',
    role_notation_vn: 'VN',
    role_notation_custom: 'Custom',
    customize_symbols: 'Edit symbols',
    reset_vn_defaults: 'Reset VN defaults',
    notation_hint: 'Example defender: VN = HV · EN = CB. Custom symbols persist locally and inside saved option bundles.',

    // Config & tactics
    game_mode_seed: 'Game mode & seed',
    blue_ctrl_tactics: 'Blue controller & tactics',
    red_ctrl_tactics: 'Red controller & tactics',
    show_sliders: 'Adjust live tactical modifier sliders',
    hide_sliders: 'Hide live tactical modifier sliders',
    live_formation_note: 'Switching formation or tactics updates that team live without resetting the other side.',
    rules_var_title: 'Match rules & VAR',
    offside_rule: 'Offside (7v7/11v11)',
    fouls_rule: 'Fouls & Free Kicks',
    var_rule: 'VAR Review',
    long_shots_rule: 'Long Shots (7v7/11v11)',
    rules_mode_note: '5v5 uses official rounded D-arc penalty area (no offside). 7v7/11v11 enable offside, VAR & Magnus long shots.',
    ai_algo_title: 'AI Football Algorithm',
    ai_overlays_title: 'AI debug overlays',
    enable_all: 'Enable all',
    defaults: 'Defaults',

    // Play-style mechanisms
    playstyle_title: 'Play-style mechanisms',
    playstyle_desc: 'Toggle real tactical algorithms executed by players during build-up, transitions, and defending.',
    ps_one_two: 'Wall-pass 1-2 bursts',
    ps_offside_trap: 'Offside trap line (7v7/11v11)',
    ps_high_press_trap: 'High-press lane screener',
    ps_early_crosses: 'Early crosses from deep',
    ps_direct_long_balls: 'Direct long balls & GK punt',
    ps_cut_inside: 'Inverted wingers cut inside',
    ps_tiki_taka: 'Tiki-taka quick triangles',

    // Option Preset Bundles
    presets_title: 'Saved option bundles',
    presets_desc: 'Save & restore complete setups: mode, duration, formations, tactics, sliders, play-styles, overlays, role notation, and language.',
    preset_name_placeholder: 'Bundle name (e.g. Tiki-Taka 7v7 VN)',
    save_bundle: 'Save bundle',
    update_bundle: 'Overwrite',
    apply_bundle: 'Apply',
    builtin_badge: 'Built-in',
    bundle_saved: 'Saved option bundle',
    bundle_applied: 'Applied option bundle',
    bundle_deleted: 'Deleted option bundle',
    no_custom_bundles: 'No custom bundles saved yet.',

    // Overlay labels
    ov_jerseyNumbers: 'Inside circle label',
    ov_playerRoles: 'Role / # above',
    ov_targetPositions: 'Target positions',
    ov_formationAnchors: 'Formation anchors',
    ov_passingLanes: 'Passing lanes',
    ov_pressingAssignments: 'Pressing & cover',
    ov_velocityVectors: 'Velocity vectors',
    ov_ballTrajectory: 'Ball trajectory',
    ov_tacticalPhase: 'Tactical phase',
    ov_movementIntentions: 'Movement intents',
    ov_ballPossession: 'Possession ring',
    ov_stuckWarnings: 'Stuck warnings',
    ov_staminaBars: 'Stamina bars',
    ov_lineLinks: 'Rank connector lines',

    // Stats & Feed
    match_stats: 'Match statistics',
    metric: 'Metric',
    possession: 'Possession',
    shots_on_target: 'Shots on target',
    expected_goals: 'Expected goals (xG)',
    pass_accuracy: 'Pass accuracy',
    tab_stats: 'Live stats',
    tab_events: 'Events',
    tab_inspect: 'Inspector',
    passes: 'Passes',
    shots: 'Shots',
    long_shots: 'Long shots',
    saves: 'Saves',
    gk_catch_parry: 'GK Catch / Parry',
    interceptions: 'Interceptions',
    cross_through: 'Cross / Through',
    set_pieces: 'Thr / Cor / GK',
    fouls_offside: 'Fouls / Offside',
    fk_pen_var: 'FK / Pen / VAR',
    gk_sweeps: 'GK sweeps',
    avg_width: 'Avg width',
    avg_spacing: 'Avg spacing',
    stuck_orbits: 'Stuck / Orbits',
    event_feed: 'Match event feed',
    events: 'events',

    // Sliders
    defensiveLine: 'Defensive line',
    width: 'Team width',
    pressingIntensity: 'Pressing',
    progressionBias: 'Directness',
    shootBias: 'Shot willingness',
    passBias: 'Pass tempo',
    modifiers_live: 'live',
    modifiers_ppo: 'controlled by PPO',

    // Focus dock
    zoom: 'Zoom',
    speed: 'Speed',

    // League
    league_title: 'AI Football League (Demo)',
    league_desc: 'Deterministic local round-robin championship powered by the real simulation engine. Every club runs its own formation and tactical identity.',
    sim_round: 'Simulate Matchday',
    sim_season: 'Simulate Full Season',
    new_season: 'New Season',
    watch_live: 'Watch Live',
    standings: 'Standings',
    fixtures: 'Fixtures',
    round: 'Round',
    club: 'Club',
    formation: 'Formation',
    style: 'Style',
    played: 'P',
    won: 'W',
    drawn: 'D',
    lost: 'L',
    gf: 'GF',
    ga: 'GA',
    gd: 'GD',
    pts: 'PTS',
    form: 'Form',

    // Settings
    settings_title: 'Settings & local storage',
    settings_desc: 'Configure defaults, official law clock compression ratios (e.g. 90 min match compressed into 10 min watch time), and language.',
    lab_defaults: 'Lab defaults',
    default_mode_label: 'Default game mode',
    default_duration_label: 'Default match duration (seconds)',
    default_workers_label: 'Default PPO workers',
    default_seed_label: 'Default base seed',
    auto_save_replays_label: 'Automatically save match replay to ./data/replays at full-time',
    time_scale_title: 'Official law match duration & time divisor',
    time_scale_desc: 'Clocks display official law time (5v5: 40:00, 7v7: 60:00, 11v11: 90:00). Choose how many real minutes each match runs.',
    watch_min_5v5: '5v5 (40m law) watch minutes',
    watch_min_7v7: '7v7 (60m law) watch minutes',
    watch_min_11v11: '11v11 (90m law) watch minutes',
    language_label: 'Interface language',
    save_settings: 'Save settings',
    storage_title: 'Local storage breakdown',
    export_backup: 'Export Lab Backup JSON',
    offline_title: 'Offline runtime verification',
    offline_desc: 'Football AI Lab 2D operates strictly on your local machine using Node.js, Express, Worker Threads, and JSON storage inside ./data/. No cloud AI APIs, external databases, or remote telemetry are required.',

    // V4.0 Gameplay sliders, Sound, Momentum, Discipline, Subs & Custom League
    gameplay_balance_title: 'Gameplay balance (Realism ↔ Arcade)',
    preset_realistic: 'Realistic',
    preset_balanced: 'Balanced',
    preset_arcade: 'Arcade',
    gk_reflex: 'GK reflex',
    shot_power: 'Shot power',
    finishing_acc: 'Finishing',
    match_tempo: 'Match tempo',
    stamina_drain: 'Stamina drain',
    auto_subs: 'Auto substitutions',
    momentum_title: 'Momentum & xG timeline',
    cards_yc_rc: 'Yellow / Red cards',
    subs_used: 'Substitutions',
    sub_blue: 'Sub Blue',
    sub_red: 'Sub Red',
    bench_title: 'Tactical bench & stamina',
    add_club: 'Add Club',
    manage_clubs: 'Custom & PPO Clubs',
    save_club: 'Save Club',
    delete_club: 'Delete',
    league_saved: 'Saved locally',
    kick_off: 'Kick Off',
    kick_off_sub: 'Players are lined up and ready — press Kick Off to begin the match',
    sub_queued: 'queued',
    stoppage_time: 'Added time',
    walking_off: 'Walking off',
    walking_on: 'Coming on',
    stamina_bars: 'Stamina bars',
    toggle_stamina: 'Stamina',
    highlights_btn: 'Highlights',
    instant_replay_title: 'Goal & Highlight Replay',
    highlight_clips: 'Highlight moments',
    loop_clip: 'Loop clip',
    replay_title: 'Match replay & goal highlights',
    replay_desc: 'Review recorded matches frame-by-frame or jump straight into slow-motion goal, save, and VAR highlight clips.',
    open_in_analysis: 'Open in Analysis',
    shot_map_title: 'Shot map & xG quality',
    territory_title: 'Territory & tactical phase control',
    player_ratings_title: 'Player performance & match ratings',
    replay_event_btn: 'Replay',

    // Dashboard
    dash_subtitle: 'Local offline simulation and reinforcement-learning research workbench. Live matches, tactical analysis, deterministic evaluations, replays, experiments, and parallel PPO workers share one 30 Hz physics engine.',
    dash_active_match: 'Active match',
    dash_ppo_trainer: 'PPO trainer',
    dash_models_champ: 'Models / Champion',
    dash_experiments: 'Experiments',
    dash_saved_replays: 'Saved replays',
    dash_live_shape: 'Live team shape snapshot',
    dash_live_shape_sub: 'Measured directly from the active simulation engine',
    dash_inspect_pitch: 'Inspect pitch',
    dash_recent_matches: 'Recent recorded matches',
    dash_view_all: 'View all',
    dash_no_replays: 'No saved replays yet. Record a match from Match Center.',
    dash_recent_runs: 'Recent training runs',
    dash_open_training: 'Open Training Lab',
    dash_no_runs: 'No completed training runs logged yet. Start a run in Training Lab or Experiment Center to compare results here.',
    dash_layer_a: 'Layer A · Tactical rules',
    dash_layer_a_desc: 'Formation anchors (5v5, 7v7, 11v11), role responsibilities, goalkeeper box containment, and strict 1-presser / 1-cover allocation stay enforced regardless of policy quality.',
    dash_layer_b: 'Layer B · Centralized decision brain',
    dash_layer_b_desc: 'One Team Agent per side analyzes full state, chooses passing lanes, evaluates shot xG, and applies live tactical presets/sliders or bounded PPO modifiers.',
    dash_layer_c: 'Layer C · Movement & physics',
    dash_layer_c_desc: 'Fixed 30 Hz damped PD arrival steering, bounded separation, anti-orbit tangential damping, stuck recovery without teleportation, and soft ball dribbling.',

    // Training Lab
    train_title: 'Parallel PPO training lab',
    train_desc: 'Runs local Node worker threads executing the shared deterministic simulation engine. All losses, entropy, FPS, and evaluation win rates are genuine runtime measurements.',
    train_start: 'Start training',
    train_restart: 'Restart',
    train_save_ckpt: 'Save checkpoint',
    train_config: 'PPO configuration',
    train_workers: 'Worker monitor',
    train_history: 'Training run history',
    train_no_runs: 'No historical runs recorded yet.',

    // Model Lab
    models_title: 'Model laboratory',
    models_desc: 'Manage local checkpoints saved in ./data/models, promote Champions, run deterministic evaluations against Baseline or Champion, rename, archive, or import/export JSON.',
    models_show_archived: 'Show archived',
    models_import: 'Import JSON',
    models_load_blue: 'Load as Blue',
    models_load_red: 'Load as Red',
    models_compare: 'Historical comparison',

    // Experiments
    exp_title: 'Experiment center',
    exp_desc: 'Define reproducible PPO research configurations, launch runs through the shared worker trainer, inspect outcomes, and compare experiments side by side.',
    exp_new: 'New experiment',
    exp_save: 'Save experiment',
    exp_saved_list: 'Saved experiments',
    exp_compare_hint: 'Select 2 checkboxes to compare',
    exp_compare_title: 'Experiment comparison',

    // Analysis
    analysis_title: 'Tactical analysis',
    analysis_desc: 'Heatmaps, passing networks, average formation shape, individual metrics, and AI decision logs derived strictly from sampled simulation telemetry.',
    analysis_live_source: 'Live active match',
    analysis_heatmap: 'Position heatmap',
    analysis_pass_net: 'Passing network & avg shape',
    analysis_pass_legend: 'Green completed · Amber intercepted · Cyan progressive',
    analysis_decision_log: 'AI decision log',

    // Replay
    replay_saved_list: 'Saved replays',
    replay_no_saved: 'No replays saved yet.',
    replay_events_now: 'Events up to current frame',
    replay_no_events_now: 'No events yet at this timestamp.',
    replay_select_prompt: 'Select a recorded match to inspect playback.',

    // Inspector
    insp_title: 'Player inspector',
    insp_empty: 'Click or hover any player circle on the pitch to inspect coordinates, velocity, target, intent, and tactical status.',
    insp_stamina: 'Stamina',
    insp_id: 'Player ID',
    insp_team_jersey: 'Team / Jersey',
    insp_role: 'Role / Symbol',
    insp_phase: 'Tactical phase',
    insp_discipline: 'Discipline',
    insp_position: 'Position (m)',
    insp_velocity: 'Velocity (m/s)',
    insp_target: 'Target (m)',
    insp_dist_target: 'Distance to target',
    insp_intent: 'Intent',
    insp_action: 'Current action',
    insp_possession: 'Possession',
    insp_last_action: 'Last action',
    insp_stuck: 'Stuck status',
    insp_clean: 'Clean',
    insp_yc: '1 Yellow card',
    insp_rc: 'Red card (Sent off)',
    insp_carrier: 'Ball carrier',
    insp_presser: 'Primary presser',
    insp_cover: 'Cover defender',
    insp_offball: 'Off-ball',
    insp_gathering: 'Gathering live momentum & xG data…',
  },
  vi: {
    // Nav (giữ các ký hiệu tiếng Anh quen thuộc)
    nav_dashboard: 'Tổng quan',
    nav_simulation: 'Trận đấu',
    nav_league: 'Giải đấu',
    nav_training: 'Huấn luyện',
    nav_models: 'Models',
    nav_analysis: 'Phân tích',
    nav_experiments: 'Thí nghiệm',
    nav_replay: 'Xem lại',
    nav_settings: 'Cài đặt',
    btn_live_match: 'Xem trực tiếp',
    btn_new_match: 'Trận mới',
    btn_start_match: 'Bắt đầu',

    // Common
    cancel: 'Hủy',
    save: 'Lưu',
    delete: 'Xóa',
    clear: 'Bỏ chọn',
    refresh: 'Làm mới',
    loading: 'Đang tải…',
    all: 'Tất cả',
    both_teams: 'Cả hai đội',
    blue_only: 'Chỉ Blue',
    red_only: 'Chỉ Red',
    connecting: 'Đang kết nối engine mô phỏng cục bộ…',

    // Match toolbar
    blue: 'Blue',
    red: 'Red',
    pause: 'Tạm dừng',
    resume: 'Tiếp tục',
    stop: 'Kết thúc',
    reset: 'Đặt lại',
    save_replay: 'Lưu replay',
    analyze: 'Phân tích',
    focus_mode: 'Phóng to sân',
    exit_focus: 'Thu nhỏ',
    apply: 'Áp dụng',
    law_clock: 'Giờ luật',
    real_time: 'Thực tế',
    mute_audio: 'Tắt tiếng',
    unmute_audio: 'Bật tiếng',

    // Role notation & circle display
    circle_mode_jersey: 'Số áo',
    circle_mode_symbol: 'Kí hiệu',
    line_links_toggle: 'Nối hàng',
    role_notation_title: 'Kí hiệu vị trí',
    role_notation_en: 'EN',
    role_notation_vn: 'VN',
    role_notation_custom: 'Tùy chỉnh',
    customize_symbols: 'Sửa kí hiệu',
    reset_vn_defaults: 'Mặc định VN',
    notation_hint: 'Ví dụ hậu vệ: VN = HV · EN = CB. Kí hiệu tùy chỉnh được lưu cục bộ và đi kèm bộ tùy chọn.',

    // Config & tactics
    game_mode_seed: 'Chế độ sân & seed',
    blue_ctrl_tactics: 'Điều khiển & chiến thuật Blue',
    red_ctrl_tactics: 'Điều khiển & chiến thuật Red',
    show_sliders: 'Mở thanh trượt chỉnh chiến thuật trực tiếp',
    hide_sliders: 'Ẩn thanh trượt chỉnh chiến thuật',
    live_formation_note: 'Đổi đội hình hoặc chiến thuật cập nhật trực tiếp cho đội đó và KHÔNG reset đội bên kia.',
    rules_var_title: 'Luật thi đấu & VAR',
    offside_rule: 'Việt vị (7v7/11v11)',
    fouls_rule: 'Phạm lỗi & Đá phạt',
    var_rule: 'VAR kiểm tra',
    long_shots_rule: 'Sút xa uy lực (7v7/11v11)',
    rules_mode_note: '5v5 dùng vòng cấm hình chữ D bán nguyệt (không việt vị). 7v7/11v11 có việt vị, VAR & sút xa xoáy Magnus.',
    ai_algo_title: 'Thuật toán AI bóng đá',
    ai_overlays_title: 'Lớp hiển thị AI (Debug)',
    enable_all: 'Bật hết',
    defaults: 'Mặc định',

    // Play-style mechanisms
    playstyle_title: 'Cơ chế lối chơi nâng cao',
    playstyle_desc: 'Bật/tắt các thuật toán chiến thuật mà cầu thủ thực thi khi triển khai bóng, chuyển trạng thái và phòng ngự.',
    ps_one_two: 'Bật tường 1-2 bứt tốc',
    ps_offside_trap: 'Bẫy việt vị đồng bộ (7v7/11v11)',
    ps_high_press_trap: 'Pressing khóa hướng chuyền',
    ps_early_crosses: 'Tạt sớm từ tuyến dưới',
    ps_direct_long_balls: 'Bóng dài vượt tuyến & phát bóng GK',
    ps_cut_inside: 'Cánh ngoặt vào trong dứt điểm',
    ps_tiki_taka: 'Tiki-taka phối hợp tam giác nhanh',

    // Option Preset Bundles
    presets_title: 'Bộ tùy chọn đã lưu',
    presets_desc: 'Lưu & nạp trọn bộ cấu hình: chế độ sân, thời lượng, đội hình, chiến thuật, thanh trượt, lối chơi, lớp hiển thị, kí hiệu và ngôn ngữ.',
    preset_name_placeholder: 'Tên bộ tùy chọn (vd: Tiki-Taka 7v7 VN)',
    save_bundle: 'Lưu bộ',
    update_bundle: 'Ghi đè',
    apply_bundle: 'Nạp',
    builtin_badge: 'Có sẵn',
    bundle_saved: 'Đã lưu bộ tùy chọn',
    bundle_applied: 'Đã nạp bộ tùy chọn',
    bundle_deleted: 'Đã xóa bộ tùy chọn',
    no_custom_bundles: 'Chưa có bộ tùy chọn tùy chỉnh nào.',

    // Overlay labels
    ov_jerseyNumbers: 'Chữ trong vòng tròn',
    ov_playerRoles: 'Vị trí / Số trên đầu',
    ov_targetPositions: 'Điểm đích di chuyển',
    ov_formationAnchors: 'Neo vị trí đội hình',
    ov_passingLanes: 'Đường chuyền khả dụng',
    ov_pressingAssignments: 'Pressing & bọc lót',
    ov_velocityVectors: 'Vector vận tốc',
    ov_ballTrajectory: 'Quỹ đạo bóng',
    ov_tacticalPhase: 'Pha chiến thuật',
    ov_movementIntentions: 'Ý định di chuyển',
    ov_ballPossession: 'Vòng kiểm soát bóng',
    ov_stuckWarnings: 'Cảnh báo kẹt',
    ov_staminaBars: 'Thanh thể lực',
    ov_lineLinks: 'Nối hàng cấp đội hình',

    // Stats & Feed
    match_stats: 'Thống kê trận đấu',
    metric: 'Chỉ số',
    possession: 'Kiểm soát bóng',
    passes: 'Chuyền bóng',
    pass_accuracy: 'Chính xác chuyền',
    shots: 'Sút',
    shots_on_target: 'Sút trúng đích',
    expected_goals: 'Bàn thắng kỳ vọng (xG)',
    long_shots: 'Sút xa',
    saves: 'Cản phá',
    gk_catch_parry: 'GK bắt / đẩy',
    interceptions: 'Cắt bóng',
    cross_through: 'Tạt / Chọc khe',
    set_pieces: 'Ném / Góc / GK',
    fouls_offside: 'Lỗi / Việt vị',
    fk_pen_var: 'FK / Pen / VAR',
    gk_sweeps: 'GK quét ngoài cấm',
    avg_width: 'Độ rộng TB',
    avg_spacing: 'Cự ly TB',
    stuck_orbits: 'Kẹt / Xoay vòng',
    event_feed: 'Diễn biến trận đấu',
    events: 'sự kiện',
    tab_stats: 'Thống kê',
    tab_events: 'Diễn biến',
    tab_inspect: 'Soi cầu thủ',

    // Sliders
    defensiveLine: 'Hàng thủ dâng cao',
    width: 'Độ rộng đội hình',
    pressingIntensity: 'Cường độ pressing',
    progressionBias: 'Tấn công trực diện',
    shootBias: 'Ưu tiên sút xa',
    passBias: 'Nhịp chuyền bóng',
    modifiers_live: 'trực tiếp',
    modifiers_ppo: 'điều khiển bởi PPO',

    // Focus dock
    zoom: 'Phóng to',
    speed: 'Tốc độ',

    // League
    league_title: 'AI Football League (Demo)',
    league_desc: 'Giải đấu vòng tròn demo chạy cục bộ bằng engine thật. Mỗi câu lạc bộ AI có đội hình và phong cách chiến thuật riêng.',
    sim_round: 'Mô phỏng vòng đấu',
    sim_season: 'Mô phỏng cả mùa',
    new_season: 'Mùa giải mới',
    watch_live: 'Xem trực tiếp',
    standings: 'Bảng xếp hạng',
    fixtures: 'Lịch thi đấu',
    round: 'Vòng',
    club: 'CLB',
    formation: 'Đội hình',
    style: 'Lối chơi',
    played: 'Tr',
    won: 'T',
    drawn: 'H',
    lost: 'B',
    gf: 'BT',
    ga: 'BB',
    gd: 'HS',
    pts: 'Đ',
    form: 'Phong độ',

    // Settings
    settings_title: 'Cài đặt & lưu trữ cục bộ',
    settings_desc: 'Cấu hình mặc định, hệ số chia thời gian theo luật (ví dụ trận 11v11 là 90 phút nhưng xem trong 10 phút) và ngôn ngữ.',
    lab_defaults: 'Cấu hình mặc định',
    default_mode_label: 'Chế độ sân mặc định',
    default_duration_label: 'Thời lượng trận mặc định (giây)',
    default_workers_label: 'Số luồng PPO mặc định',
    default_seed_label: 'Seed gốc mặc định',
    auto_save_replays_label: 'Tự động lưu replay vào ./data/replays khi hết giờ',
    time_scale_title: 'Thời gian theo luật & độ chia thời lượng xem',
    time_scale_desc: 'Đồng hồ luôn hiển thị theo luật (5v5: 40:00, 7v7: 60:00, 11v11: 90:00). Chọn số phút thực tế bạn muốn xem mỗi trận.',
    watch_min_5v5: '5v5 (40p luật) xem trong (phút)',
    watch_min_7v7: '7v7 (60p luật) xem trong (phút)',
    watch_min_11v11: '11v11 (90p luật) xem trong (phút)',
    language_label: 'Ngôn ngữ giao diện',
    save_settings: 'Lưu cài đặt',
    storage_title: 'Dung lượng lưu trữ cục bộ',
    export_backup: 'Xuất sao lưu JSON',
    offline_title: 'Xác thực chạy offline',
    offline_desc: 'Football AI Lab 2D chạy hoàn toàn cục bộ bằng Node.js, Express, Worker Threads và dữ liệu JSON trong ./data/. Không cần API AI đám mây, database ngoài hay theo dõi từ xa.',

    // V4.0 Gameplay sliders, Sound, Momentum, Discipline, Subs & Custom League
    gameplay_balance_title: 'Cân bằng lối chơi (Thực tế ↔ Arcade)',
    preset_realistic: 'Thực tế',
    preset_balanced: 'Cân bằng',
    preset_arcade: 'Arcade',
    gk_reflex: 'Phản xạ GK',
    shot_power: 'Lực sút',
    finishing_acc: 'Dứt điểm',
    match_tempo: 'Nhịp độ trận',
    stamina_drain: 'Hao thể lực',
    auto_subs: 'Tự động thay người',
    momentum_title: 'Biểu đồ momentum & xG',
    cards_yc_rc: 'Thẻ vàng / Thẻ đỏ',
    subs_used: 'Thay người',
    sub_blue: 'Thay Blue',
    sub_red: 'Thay Red',
    bench_title: 'Ghế dự bị & thể lực',
    add_club: 'Thêm CLB',
    manage_clubs: 'CLB tùy chỉnh & PPO',
    save_club: 'Lưu CLB',
    delete_club: 'Xóa',
    league_saved: 'Đã lưu cục bộ',
    kick_off: 'Kick Off · Bắt đầu',
    kick_off_sub: 'Hai đội đã vào vị trí sẵn sàng — nhấn Kick Off để giao bóng bắt đầu trận đấu',
    sub_queued: 'chờ thay',
    stoppage_time: 'Bù giờ',
    walking_off: 'Đang rời sân',
    walking_on: 'Đang vào sân',
    stamina_bars: 'Thanh thể lực',
    toggle_stamina: 'Thể lực',
    highlights_btn: 'Xem bàn thắng',
    instant_replay_title: 'Xem lại bàn thắng & Highlight',
    highlight_clips: 'Tình huống nổi bật',
    loop_clip: 'Lặp đoạn',
    replay_title: 'Xem lại trận đấu & bàn thắng',
    replay_desc: 'Tua từng khung hình hoặc nhảy thẳng đến các pha ghi bàn, cản phá GK, sút xa xoáy và VAR ở tốc độ chậm.',
    open_in_analysis: 'Mở Phân tích',
    shot_map_title: 'Bản đồ cú sút & chất lượng xG',
    territory_title: 'Kiểm soát không gian & pha chiến thuật',
    player_ratings_title: 'Chấm điểm & hiệu suất cầu thủ',
    replay_event_btn: 'Xem lại',

    // Dashboard
    dash_subtitle: 'Nền tảng mô phỏng bóng đá offline và nghiên cứu học tăng cường. Trận đấu trực tiếp, phân tích chiến thuật, đánh giá tất định, replay, thí nghiệm và PPO song song cùng dùng chung engine vật lý 30 Hz.',
    dash_active_match: 'Trận đang chạy',
    dash_ppo_trainer: 'Bộ huấn luyện PPO',
    dash_models_champ: 'Models / Vô địch',
    dash_experiments: 'Thí nghiệm',
    dash_saved_replays: 'Replay đã lưu',
    dash_live_shape: 'Ảnh chụp cự ly đội hình',
    dash_live_shape_sub: 'Đo trực tiếp từ engine mô phỏng đang chạy',
    dash_inspect_pitch: 'Xem sân đấu',
    dash_recent_matches: 'Các trận đã lưu gần đây',
    dash_view_all: 'Xem tất cả',
    dash_no_replays: 'Chưa có replay nào. Hãy lưu trận đấu từ mục Trận đấu.',
    dash_recent_runs: 'Lịch sử chạy huấn luyện gần đây',
    dash_open_training: 'Mở Huấn luyện',
    dash_no_runs: 'Chưa có lượt huấn luyện nào hoàn tất. Hãy bắt đầu ở mục Huấn luyện hoặc Thí nghiệm.',
    dash_layer_a: 'Tầng A · Luật chiến thuật',
    dash_layer_a_desc: 'Điểm neo đội hình (5v5, 7v7, 11v11), trách nhiệm vị trí, giới hạn vòng cấm GK và phân công 1 người pressing / 1 bọc lót luôn được giữ vững.',
    dash_layer_b: 'Tầng B · Bộ não trung tâm',
    dash_layer_b_desc: 'Mỗi đội có 1 Team Agent phân tích toàn sân, chọn đường chuyền, đánh giá xG và áp dụng chiến thuật hoặc tham số PPO.',
    dash_layer_c: 'Tầng C · Di chuyển & vật lý',
    dash_layer_c_desc: 'Điều khiển PD 30 Hz ổn định, tách cự ly giới hạn, chống chạy vòng tròn, phục hồi kẹt không dịch chuyển tức thời và rê bóng mượt.',

    // Training Lab
    train_title: 'Phòng huấn luyện PPO song song',
    train_desc: 'Chạy nhiều luồng worker Node cục bộ trên cùng engine mô phỏng tất định. Mọi chỉ số loss, entropy, FPS và tỉ lệ thắng đều là số đo thật.',
    train_start: 'Bắt đầu huấn luyện',
    train_restart: 'Chạy lại',
    train_save_ckpt: 'Lưu checkpoint',
    train_config: 'Cấu hình PPO',
    train_workers: 'Giám sát worker',
    train_history: 'Lịch sử huấn luyện',
    train_no_runs: 'Chưa có lượt huấn luyện nào được ghi lại.',

    // Model Lab
    models_title: 'Phòng thí nghiệm Model',
    models_desc: 'Quản lý các checkpoint cục bộ trong ./data/models, phong Champion, đánh giá với Baseline/Champion, đổi tên, lưu trữ hoặc nhập/xuất JSON.',
    models_show_archived: 'Hiện bản lưu trữ',
    models_import: 'Nhập JSON',
    models_load_blue: 'Nạp đội Blue',
    models_load_red: 'Nạp đội Red',
    models_compare: 'So sánh lịch sử',

    // Experiments
    exp_title: 'Trung tâm thí nghiệm',
    exp_desc: 'Thiết lập cấu hình PPO tái lập, chạy trên cùng trainer song song, theo dõi kết quả và so sánh hai thí nghiệm cạnh nhau.',
    exp_new: 'Thí nghiệm mới',
    exp_save: 'Lưu thí nghiệm',
    exp_saved_list: 'Thí nghiệm đã lưu',
    exp_compare_hint: 'Chọn 2 ô để so sánh',
    exp_compare_title: 'So sánh thí nghiệm',

    // Analysis
    analysis_title: 'Phân tích chiến thuật',
    analysis_desc: 'Bản đồ nhiệt, mạng lưới chuyền bóng, cự ly trung bình, chỉ số từng cầu thủ và nhật ký quyết định AI trích xuất trực tiếp từ dữ liệu trận đấu.',
    analysis_live_source: 'Trận đấu đang diễn ra',
    analysis_heatmap: 'Bản đồ nhiệt vị trí',
    analysis_pass_net: 'Mạng lưới chuyền & hình dáng TB',
    analysis_pass_legend: 'Xanh lá: thành công · Vàng cam: bị cắt · Xanh ngọc: xuyên tuyến',
    analysis_decision_log: 'Nhật ký quyết định AI',

    // Replay
    replay_saved_list: 'Replay đã lưu',
    replay_no_saved: 'Chưa có replay nào được lưu.',
    replay_events_now: 'Diễn biến đến khung hiện tại',
    replay_no_events_now: 'Chưa có sự kiện tại mốc thời gian này.',
    replay_select_prompt: 'Chọn một trận đấu đã lưu để xem lại.',

    // Inspector
    insp_title: 'Thông tin cầu thủ',
    insp_empty: 'Nhấp hoặc di chuột lên bất kỳ cầu thủ nào trên sân để xem tọa độ, vận tốc, mục tiêu, ý định và trạng thái chiến thuật.',
    insp_stamina: 'Thể lực',
    insp_id: 'Mã cầu thủ',
    insp_team_jersey: 'Đội / Số áo',
    insp_role: 'Vị trí / Kí hiệu',
    insp_phase: 'Pha chiến thuật',
    insp_discipline: 'Kỷ luật',
    insp_position: 'Tọa độ (m)',
    insp_velocity: 'Vận tốc (m/s)',
    insp_target: 'Đích đến (m)',
    insp_dist_target: 'Khoảng cách tới đích',
    insp_intent: 'Ý định',
    insp_action: 'Hành động hiện tại',
    insp_possession: 'Trạng thái bóng',
    insp_last_action: 'Hành động gần nhất',
    insp_stuck: 'Trạng thái kẹt',
    insp_clean: 'Không thẻ',
    insp_yc: '1 Thẻ vàng',
    insp_rc: 'Thẻ đỏ (Rời sân)',
    insp_carrier: 'Đang giữ bóng',
    insp_presser: 'Áp sát chính',
    insp_cover: 'Bọc lót',
    insp_offball: 'Không bóng',
    insp_gathering: 'Đang thu thập dữ liệu momentum & xG…',
  },
} as const;

export type TranslationKey = keyof typeof DICT.en;

export function localizePhase(phase: MatchPhase | string | undefined, lang: AppLanguage): string {
  if (!phase) return '—';
  if (lang === 'en') return phase.replace(/_/g, ' ');
  switch (phase) {
    case 'ATTACKING':
      return 'TẤN CÔNG';
    case 'ATTACKING_TRANSITION':
      return 'CHUYỂN CÔNG';
    case 'DEFENDING':
      return 'PHÒNG NGỰ';
    case 'DEFENDING_TRANSITION':
      return 'CHUYỂN THỦ';
    case 'SET_PIECE_ATTACK':
      return 'TÌNH HUỐNG CỐ ĐỊNH (CÔNG)';
    case 'SET_PIECE_DEFEND':
      return 'TÌNH HUỐNG CỐ ĐỊNH (THỦ)';
    case 'KICKOFF':
      return 'GIAO BÓNG';
    case 'RESET':
      return 'VỀ VỊ TRÍ';
    default:
      return phase.replace(/_/g, ' ');
  }
}

export function localizeIntent(intent: string | undefined, lang: AppLanguage): string {
  if (!intent) return '—';
  if (lang === 'en') return intent.replace(/_/g, ' ');
  const map: Record<string, string> = {
    HOLD_ANCHOR: 'GIỮ VỊ TRÍ',
    HOLD_POSITION: 'GIỮ VỊ TRÍ',
    MARK_OPPONENT: 'KÈM NGƯỜI',
    SUPPORT_RUN: 'HỖ TRỢ BÓNG',
    SUPPORT_BALL: 'HỖ TRỢ BÓNG',
    WIDTH_HOLD: 'GIỮ BIÊN',
    FORWARD_RUN: 'CHẠY CHỖ TẤN CÔNG',
    OVERLAP_RUN: 'CHỒNG BIÊN',
    DROP_DEEP: 'LÙI NHẬN BÓNG',
    BOX_RUN: 'XÂM NHẬP VÒNG CẤM',
    RUN_IN_BEHIND: 'CHẠY SAU LƯNG',
    WALL_PASS_RUN: 'BẬT TƯỜNG 1-2',
    HALF_SPACE_RUN: 'XÂM NHẬP NÁCH',
    COUNTER_SPRINT: 'BỨT TỐC PHẢN CÔNG',
    PRESS_SCREEN: 'KHÓA HƯỚNG CHUYỀN',
    OPEN_LANE: 'MỞ GÓC CHUYỀN',
    RECOVER_SHAPE: 'LÙI VỀ ĐỘI HÌNH',
    RECOVER_DEFENSE: 'LÙI VỀ THỦ',
    PRESS_PRIMARY: 'ÁP SÁT BÓNG',
    PRESS_BALL: 'ÁP SÁT BÓNG',
    COVER: 'BỌC LÓT',
    COVER_SPACE: 'BỌC LÓT KHOẢNG TRỐNG',
    INTERCEPT_BALL: 'CẮT BÓNG',
    CONTEST_BALL: 'TRANH CHẤP',
    DRIBBLE: 'DẪN BÓNG',
    DRIBBLE_CARRY: 'DẪN BÓNG',
    TURN_WITH_BALL: 'XOAY NGƯỜI CHUYỀN',
    ONE_TOUCH_PASS: 'CHUYỀN 1 CHẠM',
    PASS: 'CHUYỀN BÓNG',
    CROSS: 'TẠT BÓNG',
    THROUGH_BALL: 'CHỌC KHE',
    SHOOT: 'DỨT ĐIỂM',
    RECEIVE_BALL: 'ĐÓN BÓNG',
    RECEIVE_PASS: 'ĐÓN BÓNG',
    CLEAR_BALL: 'PHÁ BÓNG',
    STUCK_RECOVERY: 'THOÁT KẸT',
    RECOVER_STUCK: 'THOÁT KẸT',
    GK_GUARD: 'GIỮ KHUNG THÀNH',
    GOALKEEP_GUARD: 'GIỮ KHUNG THÀNH',
    GK_SWEEP: 'GK QUÉT BÓNG',
    GOALKEEP_SWEEP: 'GK QUÉT BÓNG',
    GK_INTERCEPT: 'GK BẮT BÓNG',
    GK_RESTART: 'GK PHÁT BÓNG',
    SET_PIECE_TAKE: 'ĐÁ PHẠT / CỐ ĐỊNH',
    SET_PIECE_HOLD: 'CHỜ BÓNG CỐ ĐỊNH',
    TAKE_SET_PIECE: 'ĐÁ PHẠT / CỐ ĐỊNH',
    DEFEND_SET_PIECE: 'PHÒNG NGỰ CỐ ĐỊNH',
    KICKOFF_HOLD: 'ĐỨNG VỊ TRÍ GIAO BÓNG',
    KICKOFF_TAKE: 'GIAO BÓNG',
    SUB_WALK_OFF: 'RỜI SÂN THAY NGƯỜI',
    SUB_WALK_ON: 'VÀO SÂN THAY NGƯỜI',
  };
  return map[intent] ?? intent.replace(/_/g, ' ');
}

export function localizeMatchState(state: string, lang: AppLanguage): string {
  if (lang === 'en') return state.replace(/_/g, ' ');
  const map: Record<string, string> = {
    READY: 'SẴN SÀNG',
    KICKOFF: 'GIAO BÓNG',
    PLAYING: 'ĐANG ĐẤU',
    PAUSED: 'TẠM DỪNG',
    SET_PIECE: 'BÓNG CHẾT',
    VAR_REVIEW: 'KIỂM TRA VAR',
    GOAL_RESTART: 'SAU BÀN THẮNG',
    FULL_TIME: 'HẾT GIỜ',
  };
  return map[state] ?? state.replace(/_/g, ' ');
}

export function localizeSetPieceKind(kind: string, lang: AppLanguage): string {
  if (lang === 'en') return kind.replace(/_/g, ' ');
  const map: Record<string, string> = {
    THROW_IN: 'NÉM BIÊN',
    CORNER_KICK: 'PHẠT GÓC',
    GOAL_KICK: 'PHÁT BÓNG',
    FREE_KICK: 'ĐÁ PHẠT',
    PENALTY_KICK: 'PHẠT ĐỀN',
  };
  return map[kind] ?? kind.replace(/_/g, ' ');
}

export function localizeVarReason(reason: string, lang: AppLanguage): string {
  if (lang === 'en') return reason.replace(/_/g, ' ');
  const map: Record<string, string> = {
    POSSIBLE_OFFSIDE: 'NGHI VIỆT VỊ',
    PENALTY_CHECK: 'KIỂM TRA PENALTY',
    GOAL_CHECK: 'KIỂM TRA BÀN THẮNG',
    RED_CARD_CHECK: 'KIỂM TRA THẺ ĐỎ',
  };
  return map[reason] ?? reason.replace(/_/g, ' ');
}

export function localizeEventDesc(desc: string, lang: AppLanguage): string {
  if (lang === 'en' || !desc) return desc;
  return desc
    .replace(/\bKickoff — /gi, 'Giao bóng — ')
    .replace(/\bSecond half kickoff/gi, 'Giao bóng hiệp 2')
    .replace(/\bFull-time whistle/gi, 'Tiếng còi mãn cuộc')
    .replace(/\bGOAL!\s*/g, 'VÀO! ')
    .replace(/\bscores\b/gi, 'ghi bàn')
    .replace(/\blong-range strike\b/gi, 'cú sút xa')
    .replace(/\bcurved strike\b/gi, 'cú sút xoáy')
    .replace(/\bLong shot by\b/gi, 'Sút xa bởi')
    .replace(/\bShot by\b/gi, 'Dứt điểm bởi')
    .replace(/\bsaved by\b/gi, 'bị cản phá bởi')
    .replace(/\bcaught by\b/gi, 'bị bắt gọn bởi')
    .replace(/\bparried by\b/gi, 'bị đẩy ra bởi')
    .replace(/\bOFFSIDE\b/g, 'VIỆT VỊ')
    .replace(/\bVAR check:/gi, 'VAR kiểm tra:')
    .replace(/\bVAR confirms/gi, 'VAR công nhận')
    .replace(/\bVAR overturns/gi, 'VAR hủy bỏ')
    .replace(/\bYELLOW CARD\b/g, 'THẺ VÀNG')
    .replace(/\bRED CARD\b/g, 'THẺ ĐỎ')
    .replace(/\bFOUL by\b/gi, 'Phạm lỗi bởi')
    .replace(/\bFree kick awarded to\b/gi, 'Đá phạt cho')
    .replace(/\bPenalty kick awarded to\b/gi, 'Phạt đền cho')
    .replace(/\bCorner kick for\b/gi, 'Phạt góc cho')
    .replace(/\bThrow-in for\b/gi, 'Ném biên cho')
    .replace(/\bGoal kick for\b/gi, 'Phát bóng lên cho')
    .replace(/\bSubstitution\b/gi, 'Thay người')
    .replace(/\bInterception by\b/gi, 'Cắt bóng bởi')
    .replace(/\bOne-touch pass by\b/gi, 'Chuyền 1 chạm bởi')
    .replace(/\bCross attempted by\b/gi, 'Tạt bóng bởi')
    .replace(/\bThrough ball by\b/gi, 'Chọc khe bởi')
    .replace(/\bcrossed toward\b/gi, 'tạt bóng tới')
    .replace(/\bthreaded through ball to\b/gi, 'chọc khe cho')
    .replace(/\bpassed to\b/gi, 'chuyền cho')
    .replace(/\bDirect long ball by\b/gi, 'Bóng dài vượt tuyến bởi')
    .replace(/\bWall-pass 1-2\b/gi, 'Bật tường 1-2');
}

interface I18nContextValue {
  lang: AppLanguage;
  setLang: (l: AppLanguage) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
  t: (k) => DICT.en[k],
});

export const I18nProvider: React.FC<{ initialLang?: AppLanguage; children: React.ReactNode }> = ({
  initialLang = 'en',
  children,
}) => {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    try {
      const saved = window.localStorage.getItem('fai_lang');
      if (saved === 'vi' || saved === 'en') return saved;
    } catch {
      // ignore storage errors
    }
    return initialLang;
  });

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem('fai_lang', next);
    } catch {
      // ignore storage errors
    }
  };

  const toggleLang = () => setLang(lang === 'en' ? 'vi' : 'en');
  const t = (key: TranslationKey) => DICT[lang][key] ?? DICT.en[key];

  return <I18nContext.Provider value={{ lang, setLang, toggleLang, t }}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
