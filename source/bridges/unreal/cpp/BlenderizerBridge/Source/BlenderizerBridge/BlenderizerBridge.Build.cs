using UnrealBuildTool;

public class BlenderizerBridge : ModuleRules
{
	public BlenderizerBridge(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsageMode = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		// HTTP + Json for the hub; USDStage for AUsdStageActor; EditorSubsystem/UnrealEd for the editor-side subsystem
		PrivateDependencyModuleNames.AddRange(new[] { "HTTP", "Json", "JsonUtilities", "USDStage", "EditorSubsystem", "UnrealEd", "Projects" });
	}
}
