#!/usr/bin/env python3
"""Tests of the mock model server that end-to-end tests run crok against: `python3 .github/scripts/test_mock_llm.py`.

relay/scripts/mock-llm.py answers OpenAI-style chat completions with scripted turns. Unit tests cover
how it reads a request (the person's words past crok's reminders, the tools offered, tool results
so far, attachments). End to end, it runs as a program on a free port and real HTTP requests check
each scripted turn, streamed and not: the plain answer, the marker command, a busy turn, a sleepy
tool call, the questions, the attachments summary, and a slow stream a client walks away from.
These pin what crok's end-to-end tests rely on; the server is not changed here.
"""

from __future__ import annotations

import importlib.util
import json
import os
import pathlib
import shlex
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from unittest import mock

REPO = pathlib.Path(__file__).resolve().parents[2]
SERVER = REPO / "relay/scripts/mock-llm.py"
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
with mock.patch.object(sys, "argv", ["mock-llm.py", "4321"]):
    spec = importlib.util.spec_from_file_location("mock_llm", SERVER)
    llm = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(llm)

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # straight to 127.0.0.1, never a proxy
TERMINAL = {"type": "function", "function": {"name": "run_terminal_command", "parameters": {
    "type": "object", "required": ["command", "is_background", "timeout_secs", "explanation"],
    "properties": {"command": {"type": "string"}, "is_background": {"type": "boolean"}, "timeout_secs": {"type": "integer"},
                   "explanation": {"type": "string"}}}}}
READ_FILE = {"type": "function", "function": {"name": "read_file", "parameters": {"type": "object"}}}
REMINDER = {"role": "user", "content": "<system-reminder>An MCP server connected.</system-reminder>"}


def user(text: str) -> dict:
    return {"role": "user", "content": text}


def query(text: str) -> dict:
    return user(f"<user_query>\n{text}\n</user_query>")


def tool_result(text: str) -> dict:
    return {"role": "tool", "tool_call_id": "call_1", "content": text}


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Reading(unittest.TestCase):
    def test_the_port_is_the_first_argument(self):
        self.assertEqual(llm.PORT, 4321)

    def test_the_persons_words_past_crok_reminders(self):
        body = {"messages": [{"role": "system", "content": "sys"}, user("first"), {"role": "assistant", "content": "a"},
                             {"role": "user", "content": [{"type": "text", "text": "second"}, {"type": "image_url"}, "odd"]}, REMINDER]}
        self.assertEqual(llm.last_user_text(body), "second ")
        self.assertEqual(llm.last_user_text({"messages": [REMINDER]}), "")
        self.assertEqual(llm.last_user_text({}), "")

    def test_the_terminal_tools_arguments_follow_its_schema(self):
        self.assertEqual(llm.terminal_call({"tools": [READ_FILE, TERMINAL]}, "ls"),
                         {"command": "ls", "is_background": False, "timeout_secs": 30, "explanation": "e2e"})
        bare = {"type": "function", "function": {"name": "run_terminal_command"}}
        self.assertEqual(llm.terminal_call({"tools": [bare]}, "ls"), {"command": "ls"})
        self.assertIsNone(llm.terminal_call({"tools": [READ_FILE]}))
        self.assertIsNone(llm.terminal_call({}))

    def test_the_file_tool(self):
        self.assertEqual(llm.read_call({"tools": [READ_FILE]}, "steps/step-0.txt"), {"target_file": "steps/step-0.txt"})
        self.assertIsNone(llm.read_call({"tools": [TERMINAL]}, "x"))

    def test_a_busy_turn_counts_its_tool_results(self):
        self.assertIsNone(llm.busy_turn({"messages": [query("hello")]}))
        self.assertEqual(llm.busy_turn({"messages": [query("be BUSY 3 please"), REMINDER]}), (3, 0))
        messages = [query("old busy 9"), query("busy 2"), {"role": "assistant"}, tool_result("a"), {"role": "assistant"}, tool_result("b")]
        self.assertEqual(llm.busy_turn({"messages": messages}), (2, 2))

    def test_attachments(self):
        body = {"messages": [{"role": "user", "content": [{"type": "image_url"}, {"type": "input_image"}, {"type": "text", "text": "see"}]},
                             {"role": "assistant", "content": [{"type": "image"}]},
                             {"role": "user", "content": [{"type": "image"}, {"type": "text", "text": "file: ATTACHMENT-MARKER-42"}]}]}
        self.assertEqual(llm.attachment_summary(body), "images=3 marker=yes")
        self.assertEqual(llm.attachment_summary({"messages": [user("nothing")]}), "images=0 marker=no")

    def test_the_turns_query_tool_text_and_last_role(self):
        body = {"messages": [query("ask me something"), REMINDER, {"role": "assistant"}, tool_result("Red; Small")]}
        self.assertIn("ask me something", llm.latest_query(body))
        self.assertEqual(llm.latest_query({"messages": [user("plain")]}), "plain")
        self.assertEqual((llm.last_tool_text(body), llm.last_role(body)), ("Red; Small", "tool"))
        self.assertEqual((llm.last_tool_text({"messages": [user("x")]}), llm.last_role({})), ("", None))


# ---------------------------------------------------------------------------------------------
# End to end: the server as a program
# ---------------------------------------------------------------------------------------------


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.marker = pathlib.Path(cls.tmp.name, "a marker file")
        for _ in range(5):
            cls.port = free_port()
            cls.proc = subprocess.Popen([sys.executable, "-u", str(SERVER), str(cls.port)], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                        text=True, env={**os.environ, "E2E_MARKER": str(cls.marker), "PYTHONDONTWRITEBYTECODE": "1"})
            cls.banner = cls.proc.stdout.readline()
            if cls.banner:
                break
            cls.proc.wait()  # the port was taken in between: try another
        assert cls.banner == f"mock llm on {cls.port}\n", cls.proc.stderr.read()
        cls.url = f"http://127.0.0.1:{cls.port}"

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=10)
        cls.proc.stdout.close()
        cls.proc.stderr.close()
        cls.tmp.cleanup()

    def post(self, body: dict | bytes, timeout: float = 30):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        request = urllib.request.Request(self.url + "/v1/chat/completions", data=data, headers={"Content-Type": "application/json"})
        return OPENER.open(request, timeout=timeout)

    def complete(self, messages: list, **extra) -> dict:
        with self.post({"model": "smoke-model", "messages": messages, **extra}) as response:
            self.assertEqual(response.headers["Content-Type"], "application/json")
            return json.loads(response.read())

    def stream(self, messages: list, **extra) -> list[dict]:
        """The chunks of a streamed answer, checked to end with [DONE]."""
        with self.post({"model": "smoke-model", "stream": True, "messages": messages, **extra}) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual((response.headers["Content-Type"], response.headers["Cache-Control"]), ("text/event-stream", "no-cache"))
            raw = response.read().decode()
        events = [block for block in raw.split("\n\n") if block]
        self.assertTrue(all(block.startswith("data: ") for block in events), raw[:200])
        self.assertEqual(events[-1], "data: [DONE]")
        chunks = [json.loads(block[len("data: "):]) for block in events[:-1]]
        for chunk in chunks:
            self.assertEqual((chunk["id"], chunk["object"], chunk["model"]), ("mock", "chat.completion.chunk", "smoke-model"))
        return chunks

    @staticmethod
    def text(chunks: list[dict]) -> str:
        return "".join(c["choices"][0]["delta"].get("content") or "" for c in chunks if c["choices"])

    @staticmethod
    def tool_call(chunks: list[dict]) -> dict:
        calls = [call for c in chunks if c["choices"] for call in c["choices"][0]["delta"].get("tool_calls") or []]
        assert len(calls) == 1, calls
        return calls[0]

    def finish(self, chunks: list[dict]) -> str:
        reasons = [c["choices"][0]["finish_reason"] for c in chunks if c["choices"] and c["choices"][0]["finish_reason"]]
        self.assertEqual(len(reasons), 1)
        self.assertEqual(chunks[-1]["choices"], [], "the usage chunk comes last")
        self.assertIn("usage", chunks[-1])
        return reasons[0]

    def test_the_model_list(self):
        with OPENER.open(self.url + "/v1/models", timeout=10) as response:
            self.assertEqual(json.loads(response.read()), {"object": "list", "data": [{"id": "smoke-model", "object": "model"}]})

    def test_a_plain_answer_not_streamed(self):
        # A message that opens with a reminder is crok's own note and is passed over; in the prompt the words come last.
        answer = self.complete([{"role": "system", "content": "sys"}, user("<user_query>\n<system-reminder>x</system-reminder>\nhello there"),
                                REMINDER])
        self.assertEqual(answer["object"], "chat.completion")
        self.assertEqual(answer["choices"], [{"index": 0, "message": {"role": "assistant", "content": "Hi from mock: hello there"},
                                              "finish_reason": "stop"}])
        self.assertEqual(answer["usage"], {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15})

    def test_a_plain_answer_streamed_in_pieces(self):
        chunks = self.stream([user("first line\n" + "y" * 80)])
        self.assertEqual(chunks[0]["choices"][0]["delta"], {"role": "assistant", "content": ""})
        expected = "Hi from mock: " + "y" * 60
        self.assertEqual(self.text(chunks), expected, "the prompt's last line, at most 60 characters")
        pieces = [c["choices"][0]["delta"]["content"] for c in chunks[1:-2]]
        self.assertEqual(pieces, [expected[i:i + 6] for i in range(0, len(expected), 6)])
        self.assertEqual(self.finish(chunks), "stop")
        self.assertEqual(chunks[-1]["usage"], {"prompt_tokens": 120, "completion_tokens": len(pieces), "total_tokens": 120 + len(pieces)})

    def test_an_empty_request(self):
        with self.post(b"") as response:
            self.assertEqual(json.loads(response.read())["choices"][0]["message"]["content"], "Hi from mock: ")

    def test_the_marker_command_then_its_answer(self):
        messages = [query("please run the marker command")]
        chunks = self.stream(messages, tools=[TERMINAL])
        call = self.tool_call(chunks)
        self.assertEqual((call["type"], call["function"]["name"]), ("function", "run_terminal_command"))
        self.assertTrue(call["id"].startswith("call_"))
        self.assertEqual(json.loads(call["function"]["arguments"]), {"command": f"echo marker > {shlex.quote(str(self.marker))}",
                                                                     "is_background": False, "timeout_secs": 30, "explanation": "e2e"})
        self.assertEqual(self.finish(chunks), "tool_calls")
        self.assertEqual(self.text(chunks), "")
        after = self.stream(messages + [{"role": "assistant", "tool_calls": [call]}, tool_result("ok")], tools=[TERMINAL])
        self.assertEqual(self.text(after), "Ran the marker command.")

    def test_without_a_terminal_tool_the_marker_prompt_is_answered(self):
        self.assertEqual(self.text(self.stream([user("run the marker command")])), "Hi from mock: run the marker command")

    def test_a_busy_turn(self):
        messages = [query("busy 2"), REMINDER]
        first = self.stream(messages, tools=[TERMINAL, READ_FILE])
        self.assertEqual(self.text(first), "".join(f"Step 0, part {i} of the plan. " for i in range(30)))
        call = self.tool_call(first)
        self.assertEqual((call["function"]["name"], json.loads(call["function"]["arguments"])), ("read_file", {"target_file": "steps/step-0.txt"}))
        messages += [{"role": "assistant"}, tool_result("step zero")]
        second = self.stream(messages, tools=[TERMINAL])
        self.assertEqual(json.loads(self.tool_call(second)["function"]["arguments"])["command"], "echo step-1", "no file tool: the terminal")
        messages += [{"role": "assistant"}, tool_result("step-1")]
        self.assertEqual(self.text(self.stream(messages, tools=[TERMINAL])), "All 2 steps are done. " * 10)

    def test_a_sleepy_tool_call(self):
        call = self.tool_call(self.stream([user("be sleepy")], tools=[TERMINAL]))
        self.assertEqual(json.loads(call["function"]["arguments"])["command"], "sleep 30")
        after = self.stream([user("be sleepy"), {"role": "assistant"}, tool_result("stopped")], tools=[TERMINAL])
        self.assertTrue(self.text(after).startswith("Hi from mock:"))

    def test_questions_then_the_answer(self):
        messages = [query("ask me about colors"), REMINDER]
        call = self.tool_call(self.stream(messages))
        self.assertEqual((call["function"]["name"], json.loads(call["function"]["arguments"])), ("ask_user_question", llm.QUESTIONS))
        answer = "Which color do you like? Red (Recommended); Which sizes? Small, Large " * 2
        after = self.stream(messages + [{"role": "assistant", "tool_calls": [call]}, tool_result(answer)])
        self.assertEqual(self.text(after), f"Answer: {answer}")

    def test_the_attachments_a_request_carried(self):
        messages = [{"role": "user", "content": [{"type": "text", "text": "describe the attachments"}, {"type": "image_url", "image_url": {}},
                                                 {"type": "text", "text": "notes.txt: ATTACHMENT-MARKER-42"}]}]
        self.assertEqual(self.text(self.stream(messages)), "Hi from mock: images=1 marker=yes")
        self.assertEqual(self.complete(messages)["choices"][0]["message"]["content"], "Hi from mock: images=1 marker=yes")

    def test_a_slow_stream_a_client_walks_away_from(self):
        response = self.post({"stream": True, "messages": [user("go slow")]})
        started = time.monotonic()
        seen = []
        while len(seen) < 4:
            line = response.readline().decode()
            if line.startswith("data: "):
                seen.append((time.monotonic() - started, json.loads(line[len("data: "):])))
        response.close()
        self.assertEqual([c["choices"][0]["delta"].get("content") for _, c in seen], ["", "word0 ", "word1 ", "word2 "])
        self.assertGreater(seen[3][0] - seen[1][0], 0.4, "0.25 s between words")
        self.assertEqual(self.complete([user("still there?")])["choices"][0]["message"]["content"], "Hi from mock: still there?")

    def test_a_slow_stream_does_not_hold_up_other_requests(self):
        results = {}

        def slow():
            with self.post({"stream": True, "messages": [user("slow please")]}) as response:
                response.readline()
                results["slow"] = True

        thread = threading.Thread(target=slow)
        thread.start()
        started = time.monotonic()
        self.assertEqual(self.complete([user("quick")])["choices"][0]["message"]["content"], "Hi from mock: quick")
        self.assertLess(time.monotonic() - started, 5)
        thread.join(timeout=30)
        self.assertTrue(results.get("slow"))
        self.assertEqual(self.proc.poll(), None, "the server is still up")


if __name__ == "__main__":
    unittest.main()
