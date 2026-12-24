import json
from stream_watcher.alerts import build_discord_clip_embed
from stream_watcher.connectors.kick import parse_kick_pusher_event
from stream_watcher.connectors.twitch import parse_twitch_irc_line


def test_parse_kick_pusher_event():
    frame = json.dumps(
        {
            "event": "App\\Events\\ChatMessageEvent",
            "data": json.dumps(
                {
                    "content": "CLIP THAT BRO NO WAY",
                    "sender": {"username": "kickfan99"},
                }
            ),
        }
    )
    msg = parse_kick_pusher_event(frame)
    assert msg is not None
    assert msg.username == "kickfan99"
    assert msg.text == "CLIP THAT BRO NO WAY"
    assert parse_kick_pusher_event('{"event": "pusher:pong"}') is None


def test_parse_twitch_irc_line():
    line = ":kaifan!kaifan@kaifan.tmi.twitch.tv PRIVMSG #kaicenat :LMAOOOO CLIP THAT"
    msg = parse_twitch_irc_line(line)
    assert msg is not None
    assert msg.username == "kaifan"
    assert msg.text == "LMAOOOO CLIP THAT"
    assert parse_twitch_irc_line("PING :tmi.twitch.tv") is None


def test_build_discord_clip_embed():
    embed = build_discord_clip_embed(
        platform="kick",
        channel_handle="xqc",
        trigger_reason="Live chat velocity spike 5.2σ",
        zscore=5.2,
        project_url="http://localhost:3000/dashboard/projects/abc",
        top_keywords=["clip that", "lmaooo"],
        sample_messages=["CLIP THAT!!", "NO WAY 💀"],
    )
    assert embed["embeds"][0]["color"] == 0x53FC18
    assert "@xqc" in embed["embeds"][0]["title"]
    assert len(embed["embeds"][0]["fields"]) == 5
