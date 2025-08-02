"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

export async function getCurrentBudget(accountId) {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const user = await db.user.findUnique({
      where: { clerkUserId: userId },
    });

    if (!user) {
      throw new Error("User not found");
    }

    const budget = await db.budget.findFirst({
      where: {
        userId: user.id,
      },
    });

    // Get current month's expenses
    const currentDate = new Date();
    const startOfMonth = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      1
    );
    const endOfMonth = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth() + 1,
      0
    );

    const expenses = await db.transaction.aggregate({
      where: {
        userId: user.id,
        type: "EXPENSE",
        date: {
          gte: startOfMonth,
          lte: endOfMonth,
        },
        accountId,
      },
      _sum: {
        amount: true,
      },
    });

    return {
      budget: budget ? { ...budget, amount: budget.amount.toNumber() } : null,
      currentExpenses: expenses._sum.amount
        ? expenses._sum.amount.toNumber()
        : 0,
    };
  } catch (error) {
    console.error("Error fetching budget:", error);
    throw error;
  }
}

export async function updateBudget(amount) {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const user = await db.user.findUnique({
      where: { clerkUserId: userId },
    });

    if (!user) throw new Error("User not found");

    // Update or create budget
    const budget = await db.budget.upsert({
      where: {
        userId: user.id,
      },
      update: {
        amount,
      },
      create: {
        userId: user.id,
        amount,
      },
    });

    revalidatePath("/dashboard");
    return {
      success: true,
      data: { ...budget, amount: budget.amount.toNumber() },
    };
  } catch (error) {
    console.error("Error updating budget:", error);
    return { success: false, error: error.message };
  }
}

// Manual budget alert check function
export async function checkBudgetAlert() {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const user = await db.user.findUnique({
      where: { clerkUserId: userId },
      include: {
        budget: true,
        accounts: {
          where: { isDefault: true },
        },
      },
    });

    if (!user || !user.budget || !user.accounts[0]) {
      console.log("No budget or default account found");
      return { success: false, message: "No budget or default account found" };
    }

    const budget = user.budget;
    const defaultAccount = user.accounts[0];

    // Calculate current month expenses
    const startDate = new Date();
    startDate.setDate(1); // Start of current month

    const expenses = await db.transaction.aggregate({
      where: {
        userId: user.id,
        accountId: defaultAccount.id,
        type: "EXPENSE",
        date: {
          gte: startDate,
        },
      },
      _sum: {
        amount: true,
      },
    });

    const totalExpenses = expenses._sum.amount?.toNumber() || 0;
    const budgetAmount = budget.amount.toNumber();
    const percentageUsed = (totalExpenses / budgetAmount) * 100;

    console.log(`Budget Alert Check: ${percentageUsed.toFixed(1)}% used (${totalExpenses}/${budgetAmount})`);

    // Check if we should send an alert (80% threshold)
    if (percentageUsed >= 80) {
      console.log("Budget threshold exceeded! Sending alert...");
      
      // Import sendEmail here to avoid circular dependency
      const { sendEmail } = await import("./send-emails");
      const EmailTemplate = (await import("@/emails/template")).default;

      const result = await sendEmail({
        to: user.email,
        subject: `Budget Alert - ${percentageUsed.toFixed(1)}% Used`,
        react: EmailTemplate({
          userName: user.name,
          type: "budget-alert",
          data: {
            percentageUsed,
            budgetAmount: budgetAmount.toFixed(2),
            totalExpenses: totalExpenses.toFixed(2),
            accountName: defaultAccount.name,
          },
        }),
      });

      if (result.success) {
        // Update last alert sent
        await db.budget.update({
          where: { id: budget.id },
          data: { lastAlertSent: new Date() },
        });
        
        console.log("Budget alert email sent successfully!");
        return { success: true, message: "Budget alert sent", percentageUsed };
      } else {
        console.error("Failed to send budget alert email:", result.error);
        return { success: false, message: "Failed to send email", error: result.error };
      }
    } else {
      console.log("Budget threshold not exceeded yet");
      return { success: true, message: "Budget threshold not exceeded", percentageUsed };
    }
  } catch (error) {
    console.error("Error checking budget alert:", error);
    return { success: false, error: error.message };
  }
}