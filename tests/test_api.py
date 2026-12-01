import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from fastapi.testclient import TestClient
from app import main


def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(
        main, "CSV_PATH", Path(__file__).resolve().parents[1] / "data" / "devices.csv"
    )
    main.init_db()
    return TestClient(main.app)


def first_asset_tag(client):
    return client.get("/api/devices?page_size=1").json()["items"][0]["asset_tag"]


def test_csv_import_and_health(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        assert c.get("/api/health").json() == {"ok": True}
        assert c.get("/api/devices?page_size=1").json()["total"] == 560


def test_search_country_filter_and_pagination(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        asset_tag = first_asset_tag(c)
        r = c.get("/api/devices", params={"q": asset_tag, "page_size": 10})
        assert r.status_code == 200 and r.json()["items"][0]["asset_tag"] == asset_tag
        assert (
            c.get(
                "/api/devices", params={"country": "Germany", "page_size": 100}
            ).json()["total"]
            > 0
        )
        filters = c.get("/api/filters").json()
        assert "Germany" in filters["country"] and "laptop" in filters["device_type"]


def test_update_validation_and_missing_device(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        asset_tag = first_asset_tag(c)
        assert (
            c.put(
                f"/api/devices/{asset_tag}", json={"purchase_date": "not-a-date"}
            ).status_code
            == 422
        )
        assert (
            c.put(
                f"/api/devices/{asset_tag}",
                json={"purchase_date": "2025-01-01", "warranty_end": "2024-01-01"},
            ).status_code
            == 422
        )
        assert c.put("/api/devices/NOPE", json={"status": "Retired"}).status_code == 404
        r = c.put(f"/api/devices/{asset_tag}", json={"status": "Repair"})
        assert r.status_code == 200 and r.json()["status"] == "Repair"


def test_summary_counts_and_issues(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        s = c.get("/api/summary").json()
        assert s["total"] == 560 and s["needs_review"] > 0 and len(s["statuses"]) > 0
        assert c.get("/api/issues").json()["total"] > 0


def test_human_approval_applies_suggestion(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        generated = c.post("/api/suggestions/generate").json()
        assert generated["created"] > 0 and generated["mode"] == "mock"
        suggestion = generated["items"][0]
        before = c.get("/api/devices/" + suggestion["asset_tag"]).json()[
            suggestion["field"]
        ]
        result = c.post(
            f"/api/suggestions/{suggestion['id']}/decision",
            json={"decision": "approve"},
        )
        after = c.get("/api/devices/" + suggestion["asset_tag"]).json()[
            suggestion["field"]
        ]
        assert result.status_code == 200 and after == suggestion["suggested_value"]
        assert after != before


def test_duplicate_serials_are_flagged_for_manual_review(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        csv_data = (
            "asset_tag,serial_number,device_type,manufacturer,model,status,assigned_to,country,purchase_date,warranty_end,cost\n"
            "AD-9001,DUPLICATE,laptop,Apple,MacBook Pro,In Stock,,India,2026-01-01,2029-01-01,1800\n"
            "AD-9002,DUPLICATE,laptop,Apple,MacBook Air,In Stock,,India,2026-01-01,2029-01-01,1400\n"
        )
        c.post(
            "/api/devices/import",
            content=csv_data,
            headers={"Content-Type": "text/csv"},
        )
        issues = c.get("/api/issues").json()["items"]
        duplicates = [x for x in issues if "duplicated" in x["reason"]]
        assert len(duplicates) >= 2
        assert c.get("/api/summary").json()["needs_review"] > 0


def test_rejecting_suggestion_does_not_change_record(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        suggestion = c.post("/api/suggestions/generate").json()["items"][0]
        before = c.get("/api/devices/" + suggestion["asset_tag"]).json()[
            suggestion["field"]
        ]
        c.post(
            f"/api/suggestions/{suggestion['id']}/decision", json={"decision": "reject"}
        )
        after = c.get("/api/devices/" + suggestion["asset_tag"]).json()[
            suggestion["field"]
        ]
        assert after == before


def test_add_device_and_duplicate_asset_tag(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        device = {
            "asset_tag": "AD-9001",
            "device_type": "laptop",
            "manufacturer": "Apple",
            "model": "MacBook Pro",
            "status": "In Stock",
            "country": "India",
            "cost": 1800,
        }
        created = c.post("/api/devices", json=device)
        assert created.status_code == 201 and created.json()["asset_tag"] == "AD-9001"
        assert c.post("/api/devices", json=device).status_code == 409


def test_csv_import_appends_and_skips_existing_asset_tags(tmp_path, monkeypatch):
    with client(tmp_path, monkeypatch) as c:
        existing_asset = first_asset_tag(c)
        csv_data = (
            "asset_tag,serial_number,device_type,manufacturer,model,status,assigned_to,country,purchase_date,warranty_end,cost\n"
            "AD-9001,SERIAL-1,laptop,Apple,MacBook Pro,In Stock,,India,2026-01-01,2029-01-01,1800\n"
            f"{existing_asset},SERIAL-X,laptop,Apple,MacBook Air,In Stock,,India,2026-01-01,2029-01-01,1400\n"
        )
        result = c.post(
            "/api/devices/import",
            content=csv_data,
            headers={"Content-Type": "text/csv"},
        )
        assert result.status_code == 200
        assert result.json()["imported"] == 1 and result.json()["skipped"] == 1
        assert c.get("/api/devices?page_size=1").json()["total"] == 561


def test_csv_import_rejects_invalid_input_without_partial_changes(
    tmp_path, monkeypatch
):
    with client(tmp_path, monkeypatch) as c:
        csv_data = (
            "asset_tag,serial_number,device_type,manufacturer,model,status,assigned_to,country,purchase_date,warranty_end,cost\n"
            "AD-9001,SERIAL-1,laptop,Apple,MacBook Pro,In Stock,,India,2026-01-01,2029-01-01,1800\n"
            "AD-9002,SERIAL-2,laptop,Apple,MacBook Air,In Stock,,India,2026-01-01,2029-01-01,-1\n"
        )
        result = c.post(
            "/api/devices/import",
            content=csv_data,
            headers={"Content-Type": "text/csv"},
        )
        assert result.status_code == 422
        assert c.get("/api/devices?page_size=1").json()["total"] == 560


def test_live_llm_suggestion_uses_validated_structured_response(monkeypatch):
    import json

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps(
                {
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "suggested_value": "Germany",
                                        "reason": "Expanded country code",
                                        "confidence": 0.97,
                                    }
                                )
                            }
                        }
                    ]
                }
            ).encode()

    monkeypatch.setenv("LLM_ENDPOINT", "https://llm.example/v1/chat/completions")
    monkeypatch.setenv("LLM_API_KEY", "test-token")
    monkeypatch.setattr(main, "urlopen", lambda req, timeout: FakeResponse())
    result = main.llm_fix(
        {"country": "DE", "asset_tag": "AD-1"}, "country", "country uses abbreviation"
    )
    assert result == ("Germany", "Expanded country code", 0.97)
