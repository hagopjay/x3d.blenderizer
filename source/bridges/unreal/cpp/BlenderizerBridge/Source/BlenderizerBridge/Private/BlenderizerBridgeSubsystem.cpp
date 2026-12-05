#include "BlenderizerBridgeSubsystem.h"

#include "Components/PrimitiveComponent.h"
#include "Dom/JsonObject.h"
#include "Editor.h"
#include "EngineUtils.h"
#include "HttpModule.h"
#include "Interfaces/IHttpResponse.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "USDStageActor.h"

static const TCHAR* StageLabel = TEXT("Blenderizer_Stage");

void UBlenderizerBridgeSubsystem::LoadFromHub()
{
	auto Req = FHttpModule::Get().CreateRequest();
	Req->SetURL(Hub + TEXT("/api/bridge/manifest"));
	Req->SetVerb(TEXT("GET"));
	Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Res, bool bOk)
	{
		if (!bOk || !Res.IsValid()) { UE_LOG(LogTemp, Warning, TEXT("Blenderizer: hub not reachable at %s"), *Hub); return; }
		OnManifest(Res->GetContentAsString());
	});
	Req->ProcessRequest();
}

void UBlenderizerBridgeSubsystem::OnManifest(const FString& Json)
{
	TSharedPtr<FJsonObject> M;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), M) || !M.IsValid() || !M->GetBoolField(TEXT("ok")))
	{
		UE_LOG(LogTemp, Warning, TEXT("Blenderizer: no manifest (%s)"), *Json.Left(200)); return;
	}
	Scene = M->GetStringField(TEXT("scene"));
	OpenRole = M->GetStringField(TEXT("open"));
	Folder = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Blenderizer"), FPaths::MakeValidFileName(Scene, TEXT('_')));
	Pending.Reset(); LocalByRole.Reset(); Bodies.Reset();
	for (const TSharedPtr<FJsonValue>& V : M->GetArrayField(TEXT("files")))
	{
		const TSharedPtr<FJsonObject> F = V->AsObject();
		// keep the hub's file names (the stage layer finds its sublayers by them); never a path from the manifest
		Pending.Add({ F->GetStringField(TEXT("role")), FPaths::GetCleanFilename(F->GetStringField(TEXT("name"))), F->GetStringField(TEXT("url")) });
	}
	const TSharedPtr<FJsonObject>* Phys = nullptr;
	if (M->TryGetObjectField(TEXT("physics"), Phys) && Phys)
	{
		for (const TSharedPtr<FJsonValue>& V : (*Phys)->GetArrayField(TEXT("bodies")))
		{
			const TSharedPtr<FJsonObject> B = V->AsObject();
			FBlenderizerBody Body;
			Body.Name = B->GetStringField(TEXT("name"));
			B->TryGetStringField(TEXT("prim"), Body.PrimPath);
			Body.MassKg = (float)B->GetNumberField(TEXT("mass"));
			Body.bFixed = B->GetBoolField(TEXT("fixed"));
			Bodies.Add(Body);
		}
	}
	FetchNext();
}

void UBlenderizerBridgeSubsystem::FetchNext()
{
	if (Pending.Num() == 0) { OpenStage(); return; }
	const FPending P = Pending.Pop();
	auto Req = FHttpModule::Get().CreateRequest();
	Req->SetURL(Hub + P.Url);
	Req->OnProcessRequestComplete().BindWeakLambda(this, [this, P](FHttpRequestPtr, FHttpResponsePtr Res, bool bOk)
	{
		if (!bOk || !Res.IsValid() || Res->GetResponseCode() != 200) { UE_LOG(LogTemp, Warning, TEXT("Blenderizer: %s failed"), *P.Url); return; }
		const FString Path = FPaths::Combine(Folder, P.Name);
		FFileHelper::SaveArrayToFile(Res->GetContent(), *Path);
		LocalByRole.Add(P.Role, Path);
		FetchNext();
	});
	Req->ProcessRequest();
}

AUsdStageActor* UBlenderizerBridgeSubsystem::FindOrSpawnStageActor()
{
	UWorld* World = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	if (!World) return nullptr;
	for (TActorIterator<AUsdStageActor> It(World); It; ++It) if (It->GetActorLabel() == StageLabel) return *It;
	AUsdStageActor* A = World->SpawnActor<AUsdStageActor>();
	if (A) A->SetActorLabel(StageLabel);
	return A;
}

void UBlenderizerBridgeSubsystem::OpenStage()
{
	const FString* Root = LocalByRole.Find(OpenRole);
	if (!Root) { UE_LOG(LogTemp, Warning, TEXT("Blenderizer: no USD for %s (x3d.nVidia may have refused it)"), *Scene); return; }
	AUsdStageActor* A = FindOrSpawnStageActor();
	if (!A) return;
	A->SetRootLayer(*Root);   // composes x3d.nVidia's layer with the hub's UsdPhysics layer, as the stage file says
	ApplyPhysics(A);
	UE_LOG(LogTemp, Log, TEXT("Blenderizer: %s from %s, %d bodies"), *Scene, **Root, Bodies.Num());
}

void UBlenderizerBridgeSubsystem::ApplyPhysics(AUsdStageActor* Actor)
{
	// UsdPhysics -> Chaos from the X3D values in the manifest; the USD importer's own physics reading is not relied on
	for (const FBlenderizerBody& B : Bodies)
	{
		UPrimitiveComponent* C = Cast<UPrimitiveComponent>(Actor->GetGeneratedComponent(B.PrimPath));
		if (!C) { UE_LOG(LogTemp, Warning, TEXT("Blenderizer: no component for %s (%s)"), *B.Name, *B.PrimPath); continue; }
		C->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
		if (B.bFixed) continue;
		C->SetMassOverrideInKg(NAME_None, B.MassKg, true);
		C->SetSimulatePhysics(true);
	}
	// gravity: the stage is Y-up metres, Unreal Z-up centimetres; the importer converts transforms and Unreal keeps its
	// own -980 cm/s^2, which is the 9.81 m/s^2 the X3D asks for in G6. Friction and restitution (the physics Material
	// on /World/Physics/X3DContact) would go on a UPhysicalMaterial: next step.
}

void UBlenderizerBridgeSubsystem::Scrub(float TimeCode)
{
	if (AUsdStageActor* A = FindOrSpawnStageActor()) A->SetTime(TimeCode);
}
