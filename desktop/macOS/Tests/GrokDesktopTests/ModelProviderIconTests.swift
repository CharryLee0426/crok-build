import SwiftUI
import XCTest
@testable import GrokDesktop

final class ModelProviderIconTests: XCTestCase {
    func testDetectsDirectProviderPrefixes() {
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openai-codex/gpt-5.4"), .openai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openai/o3-mini"), .openai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "anthropic/claude-opus-5-5"), .anthropic)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "x-ai/grok-4"), .xai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "google/gemini-2.5-pro"), .google)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "deepseek/deepseek-v4-pro"), .deepseek)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "meta/muse-wonder-1.0"), .meta)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "meta-llama/llama-4-maverick"), .meta)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "glm/glm-5.3"), .zai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "glm-cn/glm-5.3-flash"), .zai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "z-ai/glm-5"), .zai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "mistralai/devstral-medium"), .mistral)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "qwen/qwen3-coder"), .qwen)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "moonshotai/kimi-k2"), .moonshot)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "minimax/minimax-m2"), .minimax)
    }

    func testDetectsUnderlyingCompanyForOpenRouterModels() {
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/anthropic/claude-sonnet-4.6"), .anthropic)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/x-ai/grok-4"), .xai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/openai/gpt-5"), .openai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/google/gemini-2.5-flash"), .google)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/~deepseek/deepseek-flash-latest"), .deepseek)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/meta/muse-spark-1.3-contributor"), .meta)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/openrouter/auto"), .openrouter)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "openrouter/acme-lab/custom-model"), .openrouter)
    }

    func testDetectsBareIDsAndDisplayNameFallbacks() {
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "grok-code-fast", name: "Grok Code Fast"), .xai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "gpt-5.4"), .openai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "o4-mini"), .openai)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "other-claude", name: "Claude Opus (Office PC)"), .anthropic)
        XCTAssertEqual(ModelProviderBrand.detect(modelID: "custom-alias", name: "Gemini 2.5 Pro"), .google)
        XCTAssertNil(ModelProviderBrand.detect(modelID: ""))
        XCTAssertNil(ModelProviderBrand.detect(modelID: "fixture-build", name: "Fixture Build"))
    }

    func testEveryBrandShapeProducesValidNonEmptyPath() {
        let box = CGRect(x: 0, y: 0, width: 16, height: 16)
        for brand in ModelProviderBrand.allCases {
            let path = ModelProviderBrandShape(brand: brand).path(in: box)
            XCTAssertFalse(path.isEmpty, "\(brand.displayName) path should not be empty")
            let bounds = path.boundingRect
            XCTAssertGreaterThan(bounds.width, 4, "\(brand.displayName) should have visible width")
            XCTAssertGreaterThan(bounds.height, 4, "\(brand.displayName) should have visible height")
            XCTAssertGreaterThanOrEqual(bounds.minX, -0.5)
            XCTAssertGreaterThanOrEqual(bounds.minY, -0.5)
            XCTAssertLessThanOrEqual(bounds.maxX, 16.5)
            XCTAssertLessThanOrEqual(bounds.maxY, 16.5)
            XCTAssertTrue(ModelProviderBrandShape(brand: brand).path(in: .zero).isEmpty)
        }
    }
}
