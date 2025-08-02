import { NextResponse } from "next/server";
import { checkBudgetAlert } from "@/actions/budget";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/prisma";

export async function GET() {
  try {
    console.log("Test budget alert API route called");
    
    // Test 1: Check authentication
    const { userId } = await auth();
    console.log("User ID:", userId);
    
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Not authenticated" },
        { status: 401 }
      );
    }

    // Test 2: Check database connection
    const user = await db.user.findUnique({
      where: { clerkUserId: userId },
      include: {
        budget: true,
        accounts: {
          where: { isDefault: true },
        },
      },
    });
    
    console.log("User found:", !!user);
    console.log("Has budget:", !!user?.budget);
    console.log("Has default account:", !!user?.accounts[0]);
    
    if (!user) {
      return NextResponse.json(
        { success: false, error: "User not found in database" },
        { status: 404 }
      );
    }

    if (!user.budget) {
      return NextResponse.json(
        { success: false, error: "No budget found for user" },
        { status: 404 }
      );
    }

    if (!user.accounts[0]) {
      return NextResponse.json(
        { success: false, error: "No default account found" },
        { status: 404 }
      );
    }

    // Test 3: Run the actual budget alert check
    const result = await checkBudgetAlert();
    console.log("Budget alert result:", result);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Error in test budget alert route:", error);
    return NextResponse.json(
      { 
        success: false, 
        error: error.message,
        stack: error.stack 
      },
      { status: 500 }
    );
  }
} 