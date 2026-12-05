// Blenderizer -> Unreal, natively (prototype; written, not yet compiled). The same load as python/blenderizer_unreal.py:
// manifest -> files side by side -> one AUsdStageActor on the composed stage -> Chaos physics from the X3D bodies.
#pragma once

#include "CoreMinimal.h"
#include "EditorSubsystem.h"
#include "BlenderizerBridgeSubsystem.generated.h"

class AUsdStageActor;

USTRUCT(BlueprintType)
struct FBlenderizerBody
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly) FString Name;     // X3D RigidBody DEF
	UPROPERTY(BlueprintReadOnly) FString PrimPath; // the prim its ROUTE moves, e.g. /World/OB_G6_Rock_00
	UPROPERTY(BlueprintReadOnly) float MassKg = 1.f;
	UPROPERTY(BlueprintReadOnly) bool bFixed = false;
};

UCLASS()
class UBlenderizerBridgeSubsystem : public UEditorSubsystem
{
	GENERATED_BODY()
public:
	/** Hub address; local only (the hub refuses other hosts). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Blenderizer") FString Hub = TEXT("http://127.0.0.1:8930");

	/** Fetch the manifest and its files, then load the stage and apply physics. Asynchronous: logs when done. */
	UFUNCTION(BlueprintCallable, CallInEditor, Category = "Blenderizer") void LoadFromHub();

	/** Move the stage to a USD time code (the X3D keyframes arrive as time samples). */
	UFUNCTION(BlueprintCallable, Category = "Blenderizer") void Scrub(float TimeCode);

	UPROPERTY(BlueprintReadOnly, Category = "Blenderizer") FString Scene;
	UPROPERTY(BlueprintReadOnly, Category = "Blenderizer") TArray<FBlenderizerBody> Bodies;

private:
	void OnManifest(const FString& Json);
	void FetchNext();
	void OpenStage();
	void ApplyPhysics(AUsdStageActor* Actor);
	AUsdStageActor* FindOrSpawnStageActor();

	struct FPending { FString Role, Name, Url; };
	TArray<FPending> Pending;
	TMap<FString, FString> LocalByRole;   // role -> file on disk
	FString OpenRole, Folder;
};
