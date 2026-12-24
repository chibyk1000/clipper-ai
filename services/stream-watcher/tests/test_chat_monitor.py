from stream_watcher.chat_monitor import ChatMessage, ChatVelocityMonitor, score_message_hype_weight


def test_hype_keyword_scoring():
    normal_w, normal_kws = score_message_hype_weight("hello everyone")
    hype_w, hype_kws = score_message_hype_weight("BRO CLIP THAT LMAOOOOO 💀")
    assert normal_w == 1.0
    assert normal_kws == []
    assert hype_w > 5.0
    assert "clip that" in hype_kws


def test_chat_velocity_monitor_triggers_on_burst_and_respects_cooldown():
    mon = ChatVelocityMonitor(zscore_threshold=3.0, cooldown_s=30.0, min_burst_messages=6)

    # 60s of quiet normal chat (1 msg every 4 seconds)
    t0 = 1000.0
    for s in range(0, 60, 4):
        assert mon.ingest(ChatMessage(t0 + s, f"u{s}", "chill stream")) is None

    # Sudden viral burst over 2.5 seconds
    spike = None
    burst = [
        "NO WAY",
        "CLIP THAT!!",
        "LMAOOOOO 💀",
        "W CLIP CHAT",
        "HE SOLD SO HARD",
        "CLIP THAT RIGHT NOW",
        "WTF JUST HAPPENED",
        "INSANE CLUTCH",
    ]
    for i, text in enumerate(burst):
        ev = mon.ingest(ChatMessage(t0 + 61.0 + i * 0.25, f"hype_{i}", text))
        if ev:
            spike = ev
            break

    assert spike is not None
    assert spike.zscore >= 3.0
    assert len(spike.top_keywords) >= 1

    # Immediate follow-up messages inside cooldown window must NOT double-trigger
    for i in range(10):
        assert mon.ingest(ChatMessage(t0 + 65.0 + i * 0.1, f"dup_{i}", "CLIP THAT WWWW")) is None
