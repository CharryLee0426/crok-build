import XCTest

@testable import Crok

final class A2UITests: XCTestCase {
    func testParsesV10AndV08WrappedComponentsAndNormalizesProps() throws {
        let raw = """
        {
          "version": "1.0",
          "surfaceId": "release_card",
          "root": "main_col",
          "title": "Release Readiness",
          "components": [
            { "id": "main_col", "component": { "Column": { "children": { "explicitList": ["hdr", "rows"] } } } },
            { "id": "hdr", "component": { "Text": { "text": { "literalString": "Ready **v2.2.2**" }, "usageHint": "h2" } } },
            { "id": "rows", "component": { "List": { "children": { "template": { "componentId": "row_tpl", "dataBinding": "/items" } } } } },
            { "id": "row_tpl", "component": { "Text": { "text": { "literalString": "fallback", "path": "label" } } } },
            { "id": "bad", "component": "Surface" }
          ],
          "dataModel": { "count": 25, "email": "oncall@x.ai" }
        }
        """
        let snap = try XCTUnwrap(A2UISurfaceSnapshot.parse(raw))
        XCTAssertEqual(snap.surfaceId, "release_card")
        XCTAssertEqual(snap.root, "main_col")
        XCTAssertEqual(snap.title, "Release Readiness")
        XCTAssertEqual(snap.components.count, 4)
        XCTAssertFalse(snap.components.contains { $0.id == "bad" })
        XCTAssertEqual(snap.components[0].props["children"], .array([.string("hdr"), .string("rows")]))
        XCTAssertEqual(snap.components[1].props["text"], .string("Ready **v2.2.2**"))
        XCTAssertEqual(snap.components[1].props["variant"], .string("h2"))
        XCTAssertEqual(snap.components[2].props["children"], .object(["componentId": .string("row_tpl"), "path": .string("/items")]))
        XCTAssertEqual(snap.components[3].props["text"], .object(["@path": .string("label")]))
    }

    func testPointerFunctionsChecksAndSafeURLs() {
        var dm: A2UIValue = .object([:])
        dm = A2UIPointer.set(dm, pointer: "/email", value: .string("dev@example.com"))
        dm = A2UIPointer.set(dm, pointer: "/count", value: .number(25))

        XCTAssertEqual(A2UIPointer.resolve(dm, pointer: "/email"), .string("dev@example.com"))
        XCTAssertEqual(
            A2UIPointer.resolveDynamic(A2UIValue(any: ["@call": "numeric", "args": ["value": ["@path": "/count"], "min": 10, "max": 50]]), dataModel: dm),
            .bool(true)
        )
        XCTAssertEqual(
            A2UIPointer.resolveDynamic(A2UIValue(any: ["@call": "length", "args": ["value": "hi", "min": 5]]), dataModel: dm),
            .bool(false)
        )
        XCTAssertEqual(
            A2UIPointer.resolveDynamic(A2UIValue(any: ["@call": "and", "args": ["values": [true, ["@call": "equal", "args": ["a": 25, "b": ["@path": "/count"]]]]]]), dataModel: dm),
            .bool(true)
        )
        XCTAssertEqual(
            A2UIPointer.resolveDynamic(A2UIValue(any: ["@call": "or", "args": ["values": [false, true]]]), dataModel: dm),
            .bool(true)
        )
        XCTAssertTrue(A2UIPointer.isSafeURL("https://a2ui.org/specification/v1_0/"))
        XCTAssertFalse(A2UIPointer.isSafeURL("javascript:alert(1)"))
        XCTAssertFalse(A2UIPointer.isSafeURL("data:text/html,<script>"))
    }
}
